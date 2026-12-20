import { loginBodySchema } from '@opstrack/contracts';
import { ArrowRight, LoaderCircle, LockKeyhole } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ApiClientError } from '../api/client';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Notice } from '../components/ui/notice';
import { TextField } from '../components/ui/text-field';
import { useFieldErrors } from '../hooks/use-field-errors';
import { PageTitle } from '../routes/page-title';
import { signInDestination } from '../routes/paths';
import { useAuth } from './auth-provider';
import { SessionCheck } from './session-gates';

type FieldErrors = { email?: string; password?: string };

function signInMessage(error: ApiClientError | undefined) {
  if (error?.code === 'INVALID_CREDENTIALS') return 'Email or password is incorrect.';
  if (error?.status === 429) {
    const seconds = error.retryAfterSeconds;
    if (!seconds) return 'Too many sign-in attempts. Try again later.';
    return `Too many sign-in attempts. Try again after ${seconds.toLocaleString()} ${seconds === 1 ? 'second' : 'seconds'}.`;
  }
  return error?.code === 'NETWORK_ERROR' ? error.message : 'Could not sign in. Try again.';
}

export function LoginPage() {
  const { state, login } = useAuth();
  const location = useLocation();
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const reason = state.status === 'anonymous' ? state.reason : undefined;
  const {
    errors: fields,
    setErrors: setFields,
    revalidate,
  } = useFieldErrors<keyof FieldErrors>(form);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const error = failure?.error instanceof ApiClientError ? failure.error : undefined;
  const [pending, setPending] = useState(false);

  function check(field: keyof FieldErrors, value: string) {
    revalidate(field, value, () => loginBodySchema.shape[field].safeParse(value).success);
  }

  useEffect(() => {
    if (reason) title.current?.focus();
  }, [reason]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const result = loginBodySchema.safeParse({
      email: values.get('email'),
      password: values.get('password'),
    });
    setFailure(null);
    if (!result.success) {
      const errors: FieldErrors = {};
      for (const issue of result.error.issues) {
        if (issue.path[0] === 'email') errors.email = 'Enter a valid email address.';
        if (issue.path[0] === 'password') errors.password = 'Enter a password of 1 to 128 bytes.';
      }
      setFields(errors);
      return;
    }

    setFields({});
    setRevealed(false);
    setPending(true);
    try {
      await login(result.data);
    } catch (error) {
      setFailure({ error });
      if (error instanceof ApiClientError && error.code === 'INVALID_CREDENTIALS') {
        const password = form.current?.querySelector<HTMLInputElement>('#password');
        if (password) {
          password.value = '';
          password.focus();
        }
      }
    } finally {
      setPending(false);
    }
  }

  if (state.status === 'active') return <Navigate to={signInDestination(location.state)} replace />;

  return (
    <div className="m-auto w-full px-5 py-10 sm:px-8 sm:py-16">
      {state.status === 'anonymous' ? (
        <Card className="mx-auto w-full max-w-md p-6 sm:p-9">
          <PageTitle name="Sign in" />
          <span className="mb-5 grid size-11 place-items-center rounded-xl bg-accent-wash text-accent-strong">
            <LockKeyhole aria-hidden="true" size={21} />
          </span>
          <h1 ref={title} tabIndex={-1} className="text-3xl font-semibold tracking-tight">
            Sign in to OpsTrack
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Use your work account to access the incident workspace.
          </p>
          <form
            ref={form}
            noValidate
            onSubmit={(event) => void submit(event)}
            className="mt-6 grid gap-4"
          >
            {state.reason === 'expired' && (
              <Notice kind="info">Your session has ended. Sign in to continue.</Notice>
            )}
            {state.reason === 'signed-out' && <Notice kind="success">You have signed out.</Notice>}
            {failure && (
              <div className="space-y-1">
                <Notice kind="error">{signInMessage(error)}</Notice>
                {error?.requestId && (
                  <details className="text-xs text-muted">
                    <summary className="w-fit cursor-pointer py-2">Support details</summary>
                    <p className="wrap-anywhere">Request ID {error.requestId}</p>
                  </details>
                )}
              </div>
            )}
            <TextField
              id="email"
              name="email"
              label="Email address"
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              readOnly={pending}
              onBlur={(event) => check('email', event.currentTarget.value)}
              error={fields.email}
              required
            />
            <div className="relative">
              <TextField
                id="password"
                name="password"
                label="Password"
                type={revealed ? 'text' : 'password'}
                className="pr-16 [&::-ms-reveal]:hidden"
                autoComplete="current-password"
                readOnly={pending}
                onBlur={(event) => check('password', event.currentTarget.value)}
                error={fields.password}
                required
              />
              <button
                type="button"
                disabled={pending}
                onClick={() => setRevealed((current) => !current)}
                className="absolute right-1 top-7 min-h-11 rounded-md px-2 text-sm font-semibold text-accent-strong hover:underline focus-visible:outline-offset-0"
              >
                {revealed ? 'Hide' : 'Show'}
                <span className="sr-only"> password</span>
              </button>
            </div>
            <Button type="submit" disabled={pending} size="field" className="mt-1 w-full">
              {pending ? 'Signing in…' : 'Sign in'}
              {pending ? (
                <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
              ) : (
                <ArrowRight aria-hidden="true" size={16} />
              )}
            </Button>
          </form>
          <p className="mt-6 border-t border-line pt-4 text-sm leading-6 text-muted">
            For account access, contact your OpsTrack administrator.
          </p>
        </Card>
      ) : (
        <SessionCheck />
      )}
    </div>
  );
}
