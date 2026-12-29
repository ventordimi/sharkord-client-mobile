import { useForm } from '@/hooks/use-form';
import { getTrpcError } from '@sharkord/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

type TUseSettingsFormOptions<T> = {
  initialValues: T;
  onSave: (values: T, baseline: T) => Promise<void>;
  errorMessage: string;
};

// every change is saved at once, there is no bar to save with
const useSettingsForm = <T extends Record<string, unknown>>({
  initialValues,
  onSave,
  errorMessage
}: TUseSettingsFormOptions<T>) => {
  const form = useForm<T>(initialValues);
  const { values, setValues, setTrpcErrors } = form;
  const [baseline, setBaseline] = useState<T>(initialValues);
  const [isSaving, setIsSaving] = useState(false);
  // what failed is not tried again until it changes
  const tried = useRef<T>(initialValues);

  const reset = useCallback(
    (nextValues: T) => {
      tried.current = nextValues;
      setValues(nextValues);
      setBaseline(nextValues);
    },
    [setValues]
  );

  useEffect(() => {
    if (isSaving || tried.current === values) return;

    tried.current = values;

    // a toggle flipped back to where it was is no change
    if (JSON.stringify(values) === JSON.stringify(baseline)) return;

    const save = async () => {
      setIsSaving(true);

      try {
        await onSave(values, baseline);
        setBaseline(values);
      } catch (error) {
        setTrpcErrors(error);
        toast.error(getTrpcError(error, errorMessage));
      } finally {
        setIsSaving(false);
      }
    };

    save();
  }, [values, baseline, isSaving, onSave, setTrpcErrors, errorMessage]);

  return { ...form, reset };
};

export { useSettingsForm };
