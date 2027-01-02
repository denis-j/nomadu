import { SheetStack } from '../../../../components/SheetStack';
import { StepsGuard } from '../../../../hooks/useDiscardGuard';

export default function AddStopStack() {
  return (
    <StepsGuard>
      <SheetStack />
    </StepsGuard>
  );
}
