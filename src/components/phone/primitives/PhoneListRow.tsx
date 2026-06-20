import type { ReactNode } from 'react';
import { initialsFromTitle } from '../phoneCategories';

interface Props {
  title: string;
  preview?: string;
  meta?: ReactNode;
  avatarUrl?: string;
  active?: boolean;
  staticRow?: boolean;
  showAvatar?: boolean;
  onClick?: () => void;
}

export default function PhoneListRow({
  title,
  preview,
  meta,
  avatarUrl,
  active,
  staticRow,
  showAvatar = true,
  onClick,
}: Props) {
  const className = `phone-list-row${active ? ' active' : ''}${staticRow ? ' static' : ''}`;
  const body = (
    <>
      {showAvatar ? (
        avatarUrl ? (
          <img className="phone-list-avatar phone-list-avatar-image" src={avatarUrl} alt="" />
        ) : (
          <span className="phone-list-avatar" aria-hidden>
            {initialsFromTitle(title)}
          </span>
        )
      ) : null}
      <span className="phone-list-row-body">
        <div className="phone-list-title">{title}</div>
        {preview ? <div className="phone-list-preview">{preview}</div> : null}
        {meta ? <div className="phone-list-meta">{meta}</div> : null}
      </span>
    </>
  );

  if (staticRow || !onClick) {
    return <div className={className}>{body}</div>;
  }

  return (
    <button type="button" className={className} onClick={onClick}>
      {body}
    </button>
  );
}
