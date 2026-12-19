import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = '' }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-slate-800/80 bg-[#0c1c31]/90 p-5 shadow-lg shadow-black/20 ${className}`}
    >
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
        <h2 className="text-base font-semibold tracking-tight text-slate-100">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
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
    'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';
  const variants = {
    primary: 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 active:bg-cyan-600 shadow-sm shadow-cyan-500/20',
    secondary: 'border border-slate-700 bg-slate-800/80 text-slate-100 hover:bg-slate-700/80',
    danger: 'bg-red-600 text-white hover:bg-red-500 active:bg-red-700 shadow-sm shadow-red-600/25',
    safe: 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 active:bg-emerald-600 shadow-sm shadow-emerald-500/25',
    ghost: 'text-slate-300 hover:bg-slate-800/70 hover:text-white',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2.5 text-sm min-h-[42px]',
    lg: 'px-5 py-3 text-base font-semibold min-h-[50px]',
  };
  return (
    <button type={type} className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...rest}>
      {children}
    </button>
  );
}
