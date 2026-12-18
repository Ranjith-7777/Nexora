import type { ComponentProps, ReactNode } from "react";

export function Field({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="field">
      {label}
      <input {...props} />
    </label>
  );
}

export function Page({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="w-full max-w-3xl py-12 sm:py-16">
      <h1 className="mb-8 font-serif text-5xl tracking-tight sm:text-6xl">
        {title}
      </h1>
      {children}
    </section>
  );
}

export function Feedback({
  error,
  message,
}: {
  error: string;
  message?: string;
}) {
  return (
    <>
      {error && (
        <p className="feedback error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="feedback" role="status">
          {message}
        </p>
      )}
    </>
  );
}
