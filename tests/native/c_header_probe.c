#include "occt_c_abi.h"
_Static_assert(sizeof(OcctInstanceId) == 8, "instance IDs are 64 bit");
_Static_assert(sizeof(OcctBufferId) == 8, "buffer IDs are 64 bit");
int main(void)
{
  return occt_abi_version() == 1 ? 0 : 1;
}
