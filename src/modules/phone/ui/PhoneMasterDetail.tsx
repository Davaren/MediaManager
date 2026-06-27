import type { ReactNode } from 'react';
import NavBackButton from '../../../components/ui/NavBackButton';

interface Props {
  detailOpen: boolean;
  shellDrillIn?: boolean;
  onBack?: () => void;
  list: ReactNode;
  detail: ReactNode;
}

export default function PhoneMasterDetail({
  detailOpen,
  shellDrillIn = false,
  onBack,
  list,
  detail,
}: Props) {
  return (
    <div className={`phone-split${shellDrillIn && detailOpen ? ' phone-split--detail-open' : ''}`}>
      <div className="phone-list">{list}</div>
      <div className="phone-detail">
        {!shellDrillIn && detailOpen && onBack ? (
          <NavBackButton onClick={onBack} label="Back to list" />
        ) : null}
        {detail}
      </div>
    </div>
  );
}
