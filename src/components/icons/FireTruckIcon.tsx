type Props = {
  size?: number
  className?: string
}

/**
 * Пожарная машина (боковой вид) в стиле lucide: кабина, кузов,
 * лестница на крыше, мигалка и колёса.
 */
export default function FireTruckIcon({ size = 20, className }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {/* кузов */}
      <path d="M2.5 16.5V9.5A1.5 1.5 0 0 1 4 8h8.5v8.5" />
      {/* кабина со скошенным лобовым стеклом */}
      <path d="M12.5 16.5V8h3.6a1 1 0 0 1 .79.39l3.2 4.1a1 1 0 0 1 .21.62v3.39" />
      {/* окно кабины */}
      <path d="M16.2 9.3h1.9l1.9 2.4h-3.8z" />
      {/* лестница на крыше кузова */}
      <path d="M3.5 6.6h8.4M3.5 4.6h8.4M5.2 4.2v2.8M7.4 4.2v2.8M9.6 4.2v2.8M4 6.6V8M11.4 6.6V8" />
      {/* мигалка на крыше кабины */}
      <path d="M13.8 8V7.2a.8.8 0 0 1 .8-.8h1.4a.8.8 0 0 1 .8.8V8" />
      {/* днище между колёсами */}
      <path d="M2.5 16.5h2M9 16.5h6M19.2 16.5h1.3" />
      {/* колёса */}
      <circle cx="6.8" cy="17.6" r="1.9" />
      <circle cx="17.2" cy="17.6" r="1.9" />
    </svg>
  )
}
