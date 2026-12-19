import type { ReactNode, Ref } from 'react';

export function PageHeader({
  title,
  description,
  children,
  titleRef,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1
          ref={titleRef}
          tabIndex={-1}
          className="w-fit wrap-anywhere text-3xl font-semibold tracking-tight sm:text-4xl"
        >
          {title}
        </h1>
        {description && <p className="mt-2 text-sm leading-6 text-muted">{description}</p>}
      </div>
      {children}
    </header>
  );
}
