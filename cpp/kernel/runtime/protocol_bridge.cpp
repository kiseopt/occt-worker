// OCCT exchange process-global unit guard.
#include "kernel_support.hpp"
namespace occt_worker {
IGESUnitGuard::~IGESUnitGuard()
{
  Interface_Static::SetIVal("xstep.cascade.unit", myPreviousStatic);
  UnitsMethods::SetCasCadeLengthUnit(myPrevious);
}
}
