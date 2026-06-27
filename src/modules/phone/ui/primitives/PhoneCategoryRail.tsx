import type { PhoneCategory, PhoneCategoryIssue } from '../../../../shared/types';
import {
  PHONE_CATEGORY_LABELS,
  PHONE_CATEGORY_ORDER,
  categoryIcon,
  unavailableReasonFor,
} from '../phoneCategories';

interface Props {
  categories: PhoneCategory[];
  unavailable?: PhoneCategoryIssue[];
  active: PhoneCategory;
  onChange: (category: PhoneCategory) => void;
}

export default function PhoneCategoryRail({
  categories,
  unavailable,
  active,
  onChange,
}: Props) {
  const availableSet = new Set(categories);

  return (
    <nav className="phone-category-rail" aria-label="Phone data categories">
      {PHONE_CATEGORY_ORDER.map((cat) => {
        const isAvailable = availableSet.has(cat);
        const reason = unavailableReasonFor(cat, unavailable);
        const label = PHONE_CATEGORY_LABELS[cat];
        return (
          <button
            key={cat}
            type="button"
            className={active === cat ? 'active' : ''}
            disabled={!isAvailable}
            title={!isAvailable ? reason ?? `${label} not available` : undefined}
            aria-current={active === cat ? 'page' : undefined}
            onClick={() => isAvailable && onChange(cat)}
          >
            <span className="phone-category-icon" aria-hidden>
              {categoryIcon(cat)}
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}
