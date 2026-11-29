"""Length-prefixed JSON/raw binary host for the actual OCCT C ABI DLL."""
import ctypes as c
import json
import os
import struct
import sys
import threading

# Preserve the pipe before OCCT's STEP writer prints to stdout.
output = os.fdopen(os.dup(sys.stdout.fileno()), 'wb', buffering=0)
os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
lock = threading.Lock()
dll_path = os.path.abspath(sys.argv[1])
dll_dir = os.add_dll_directory(os.path.dirname(dll_path)) if os.name == 'nt' else None
dll = c.CDLL(dll_path)
U = c.c_uint64
callback_type = c.CFUNCTYPE(None, U, U, c.c_void_p, c.c_size_t, c.c_void_p)
dll.occt_create.argtypes=[c.c_char_p]; dll.occt_create.restype=U
dll.occt_destroy.argtypes=[U]
dll.occt_cancel.argtypes=[U,U]
dll.occt_alloc_buffer.argtypes=[c.c_void_p,c.c_size_t]; dll.occt_alloc_buffer.restype=U
dll.occt_release_buffer.argtypes=[U]
dll.occt_get_buffer_ptr.argtypes=[U,c.POINTER(c.c_size_t)]; dll.occt_get_buffer_ptr.restype=c.c_void_p
dll.occt_invoke_async.argtypes=[U,U,c.c_char_p,U,callback_type,c.c_void_p]
instance=dll.occt_create(b'{}')
if not instance: raise RuntimeError('occt_create failed')
uploads={}

def write(message, binary=b''):
    data=json.dumps(message,separators=(',',':')).encode()
    with lock: output.write(struct.pack('<II',len(data),len(binary))+data+binary)

def materialize(value, chunks, releases):
    if isinstance(value,list): return [materialize(v,chunks,releases) for v in value]
    if not isinstance(value,dict): return value
    if 'bufferId' in value and 'byteLength' in value and 'layout' in value:
        ident=value['bufferId']; length=c.c_size_t()
        pointer=dll.occt_get_buffer_ptr(ident,c.byref(length))
        releases.append(ident)
        if length.value != value['byteLength'] or (length.value and not pointer): raise RuntimeError('Invalid native output buffer')
        offset=sum(map(len,chunks)); chunks.append(c.string_at(pointer,length.value))
        return {'layout':value['layout'],'data':{'$binary':{'byteOffset':offset,'byteLength':length.value,'type':'ArrayBuffer'}}}
    return {k:materialize(v,chunks,releases) for k,v in value.items()}

@callback_type
def callback(_instance, request, pointer, length, _context):
    releases=[]
    try:
        result=json.loads(c.string_at(pointer,length)); chunks=[]
        result=materialize(result,chunks,releases)
        result.update(type='response',id=request)
        write(result,b''.join(chunks))
    except Exception as error:
        write({'type':'response','id':request,'ok':False,'error':{'code':'HOST_ERROR','message':str(error)}})
    finally:
        for ident in releases+uploads.pop(request,[]): dll.occt_release_buffer(ident)

def decode(value, binary, allocated):
    if isinstance(value,list): return [decode(v,binary,allocated) for v in value]
    if not isinstance(value,dict): return value
    if '$binary' in value:
        descriptor=value['$binary']; offset=descriptor['byteOffset']; length=descriptor['byteLength']
        if not isinstance(offset,int) or not isinstance(length,int) or offset<0 or length<0 or offset+length>len(binary): raise ValueError('Binary slice outside frame')
        return binary[offset:offset+length]
    if '$inputBuffer' in value:
        data=decode(value['$inputBuffer'],binary,allocated)
        if not isinstance(data,bytes): raise ValueError('Input buffer requires binary frame')
        offset=value.get('byteOffset',0); length=value.get('byteLength',len(data)-offset)
        if not isinstance(offset,int) or not isinstance(length,int) or offset<0 or length<0 or offset+length>len(data): raise ValueError('Input buffer range outside bytes')
        sliced=data[offset:offset+length]; storage=c.create_string_buffer(sliced)
        ident=dll.occt_alloc_buffer(storage,len(sliced))
        if not ident: raise MemoryError('occt_alloc_buffer failed')
        allocated.append(ident); return {'bufferId':ident,'byteOffset':0,'byteLength':len(sliced)}
    return {k:decode(v,binary,allocated) for k,v in value.items()}

def read_exact(length):
    data=bytearray()
    while len(data)<length:
        chunk=sys.stdin.buffer.read(length-len(data))
        if not chunk: raise EOFError()
        data.extend(chunk)
    return bytes(data)

try:
    while True:
        header=read_exact(8); json_length,binary_length=struct.unpack('<II',header)
        if max(json_length,binary_length)>256*1024*1024: raise ValueError('Frame exceeds limit')
        message=json.loads(read_exact(json_length)); binary=read_exact(binary_length)
        request=message['id']
        if message['type']=='cancel': dll.occt_cancel(instance,request); continue
        allocated=[]
        try:
            args=decode(message.get('args',{}),binary,allocated)
            uploads[request]=allocated
            status=dll.occt_invoke_async(instance,request,json.dumps({'op':message['op'],'args':args}).encode(),0,callback,None)
            if status: raise RuntimeError('occt_invoke_async rejected: '+str(status))
        except Exception as error:
            for ident in uploads.pop(request,allocated): dll.occt_release_buffer(ident)
            write({'type':'response','id':request,'ok':False,'error':{'code':'HOST_ERROR','message':str(error)}})
except EOFError:
    pass
finally:
    dll.occt_destroy(instance)
    for items in uploads.values():
        for ident in items: dll.occt_release_buffer(ident)
