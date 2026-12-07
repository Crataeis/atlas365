import type { MouseEvent, ReactNode } from 'react';
import { useHref, useNavigate } from 'react-router';
import { Link } from '@fluentui/react-components';

/** Fluent UI link that navigates with the client-side router. */
export function AppLink({
  to,
  children,
  inline,
}: {
  to: string;
  children: ReactNode;
  inline?: boolean;
}) {
  const navigate = useNavigate();
  const href = useHref(to);
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    void navigate(to);
  };
  return (
    <Link href={href} onClick={onClick} inline={inline}>
      {children}
    </Link>
  );
}
