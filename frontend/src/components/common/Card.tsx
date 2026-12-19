import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = '' }: CardProps) {
  return (
    <div className={`rounded-xl border border-[#DDDAD0] bg-white p-5 ${className}`}>
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#171918]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-[#5A5E5B]">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'safe';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer';
  const variants = {
    primary: 'bg-[#0E5A4E] text-white hover:bg-[#0A463D] active:bg-[#083831]',
    secondary: 'border border-[#D6D3C9] bg-white text-[#171918] hover:bg-[#F4F3EF]',
    danger: 'bg-[#B42318] text-white hover:bg-[#912018] active:bg-[#7A1B14]',
    safe: 'bg-[#157347] text-white hover:bg-[#115C39] active:bg-[#0D4A2E]',
    ghost: 'text-[#3F4441] hover:bg-[#ECEAE3] hover:text-[#171918]',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2 text-sm min-h-[40px]',
    lg: 'px-5 py-2.5 text-sm font-semibold min-h-[46px]',
  };
  return (
    <button type={type} className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...rest}>
      {children}
    </button>
  );
}
