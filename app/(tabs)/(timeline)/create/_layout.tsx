import { SheetStack } from '../../../../components/SheetStack';
import { StepsGuard } from '../../../../hooks/useDiscardGuard';

export default function CreateTripStack() {
  return (
    <StepsGuard>
      <SheetStack />
    </StepsGuard>
  );
}
