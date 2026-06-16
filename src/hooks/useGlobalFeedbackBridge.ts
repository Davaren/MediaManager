import { useEffect } from 'react';
import { useConfirm } from '../context/Confirm';
import { useToast } from '../context/Toast';
import { setGlobalConfirm, setGlobalToast } from '../lib/globalFeedback';

export function useGlobalFeedbackBridge(): void {
  const { confirm } = useConfirm();
  const { showToast, showError, showSuccess } = useToast();

  useEffect(() => {
    setGlobalConfirm(confirm);
    setGlobalToast({ showToast, showError, showSuccess });
    return () => {
      setGlobalConfirm(null);
      setGlobalToast(null);
    };
  }, [confirm, showToast, showError, showSuccess]);
}
