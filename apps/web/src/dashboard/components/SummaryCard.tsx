import type { ReactNode } from 'react';

interface SummaryCardProps {
  title: string;
  value: string | number;
  icon: ReactNode;
  description: string;
}

export default function SummaryCard({ title, value, icon, description }: SummaryCardProps) {
  return (
    <article className="summary-card">
      <div className="summary-card-content">
        <p className="summary-card-title">{title}</p>
        <h2 className="summary-card-value">{value}</h2>
        <p className="summary-card-description">{description}</p>
      </div>

      <div className="summary-card-icon" aria-hidden="true">
        {icon}
      </div>
    </article>
  );
}
