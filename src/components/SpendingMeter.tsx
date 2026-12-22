import { formatCurrency } from "../utils";

export default function SpendingMeter({
  name,
  spent,
  limit,
  showName = false,
}: {
  name: string;
  spent: number;
  limit: number;
  showName?: boolean;
}) {
  if (limit <= 0) return null;
  const percent = Math.floor((spent * 100) / limit);
  const tone =
    spent >= limit
      ? "critical"
      : spent * 100 >= limit * 80
        ? "warning"
        : "safe";
  return (
    <div className={`spending-meter spending-meter--${tone}`}>
      <div className="meter-heading">
        <span>{showName ? name : "Monthly spending"}</span>
        <strong>{percent}% used</strong>
      </div>
      <div
        className="meter-track"
        role="progressbar"
        aria-label={`${name} monthly spending limit`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(percent, 100)}
        aria-valuetext={`${percent}% used`}
      >
        <span style={{ width: `${Math.min(percent, 100)}%` }} />
      </div>
      <div className="meter-detail">
        <span>
          {formatCurrency(spent / 100)} of {formatCurrency(limit / 100)}
        </span>
        <span>
          {spent > limit
            ? `${formatCurrency((spent - limit) / 100)} over`
            : spent === limit
              ? "Limit reached"
              : `${formatCurrency((limit - spent) / 100)} left`}
        </span>
      </div>
    </div>
  );
}
