import type { FormEvent, ReactNode } from 'react';
export function Form({
  children,
  submit,
  reset = false,
  className = 'inline',
}: {
  children: ReactNode;
  submit: (form: HTMLFormElement) => Promise<boolean>;
  reset?: boolean;
  className?: string;
}) {
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if ((await submit(form)) && reset) form.reset();
  }
  return (
    <form onSubmit={onSubmit} className={className}>
      {children}
    </form>
  );
}
