import { cn } from "cn";

export const Logo = ({ className }: { className?: string }) => (
  <svg
    className={cn("size-[22px] fill-none stroke-(--logo) [stroke-width:7.4]", className)}
    viewBox="0 0 100 100"
    strokeLinejoin="round"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path
      transform="translate(1 3)"
      d="M40.8 39.3 C30.2 -6.4 69.3 -5.6 57.2 37.5 C88.2 4 116.6 39.3 64.3 48.9 C110 77 76.6 105.5 50 60.3 C25.5 108.7 -3.9 84.2 36.6 52.5 C-13 59.4 1.1 16 40.8 39.3Z"
    />
  </svg>
);
