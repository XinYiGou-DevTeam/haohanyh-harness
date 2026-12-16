export const BrandMark = ({ size = 30 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    role="img"
    aria-label="Haohanyh AI"
    viewBox="0 0 40 40"
    fill="none"
  >
    <rect width="40" height="40" rx="13" fill="currentColor" />
    <path
      d="M10 29 15 11m10 18 5-18M10 23q4-7 10-3t10-3"
      stroke="white"
      strokeWidth="3.8"
      strokeLinecap="round"
    />
    <circle fill="white" cx="22" cy="10" r="2" />
  </svg>
)
