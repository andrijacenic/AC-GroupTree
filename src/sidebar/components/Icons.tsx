interface IconProps {
  size?: number;
}

function baseProps(props: IconProps) {
  const size = props.size ?? 14;
  return {
    width: size,
    height: size,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.6,
    "stroke-linecap": "round" as const,
    "stroke-linejoin": "round" as const,
    "aria-hidden": true,
    focusable: "false",
  };
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="7" cy="7" r="4.25" />
      <path d="M10.2 10.2 13.5 13.5" />
    </svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M8 3.5v9M3.5 8h9" />
    </svg>
  );
}

export function NewTabIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M7.8 5H4.5A1.5 1.5 0 0 0 3 6.5V11.5A1.5 1.5 0 0 0 4.5 13H8.5A1.5 1.5 0 0 0 10 11.5V8.2" />
      <path d="M12 1.75v4.5M9.75 4h4.5" />
    </svg>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="8" cy="8" r="2.1" />
      <path d="M8 1.6v1.4M8 13v1.4M1.6 8h1.4M13 8h1.4M3.5 3.5l1 1M11.5 11.5l1 1M12.5 3.5l-1 1M4.5 11.5l-1 1" />
    </svg>
  );
}

export function ChevronIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m6 3.5 4.5 4.5L6 12.5" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m3.5 6 4.5 4.5L12.5 6" />
    </svg>
  );
}

export function ChevronUpIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m3.5 10 4.5-4.5L12.5 10" />
    </svg>
  );
}

export function CollapseChildrenIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 4h4M2.5 8h4M2.5 12h4" />
      <path d="m8.5 9.5 2.5-2.5 2.5 2.5" />
    </svg>
  );
}

export function CollapseAllIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m3.5 8 4.5-4.5L12.5 8" />
      <path d="m3.5 13 4.5-4.5 4.5 4.5" />
    </svg>
  );
}

export function PinIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M6 2.5h4l-.7 3.2 2 2.1H4.7l2-2.1L6 2.5Z" />
      <path d="M8 7.8v5.2" />
    </svg>
  );
}

export function SpeakerIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 6.2h2L7.5 3.5v9L4.5 9.8h-2Z" />
      <path d="M10 5.6a3.2 3.2 0 0 1 0 4.8M11.8 4a5.6 5.6 0 0 1 0 8" />
    </svg>
  );
}

export function MutedIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 6.2h2L7.5 3.5v9L4.5 9.8h-2Z" />
      <path d="m10.2 6.2 3.3 3.3M13.5 6.2l-3.3 3.3" />
    </svg>
  );
}

export function UnloadedIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4 2.5h5l3 3v8H4Z" />
      <path d="M9 2.5v3h3" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 4.5h4l1.3 1.4h5.7v7.6h-11Z" />
    </svg>
  );
}

export function FolderPlusIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 4.5h4l1.3 1.4h5.7v7.6h-11Z" />
      <path d="M8 8.3v3.4M6.3 10h3.4" />
    </svg>
  );
}

export function FolderMinusIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 4.5h4l1.3 1.4h5.7v7.6h-11Z" />
      <path d="M6.3 10h3.4" />
    </svg>
  );
}

export function TagIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 2.5h5.2l5.8 5.8-5.2 5.2-5.8-5.8Z" />
      <circle cx="5.6" cy="5.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function EditIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m3 11.5-.3 2 2-.3 7.8-7.8-1.7-1.7Z" />
      <path d="m9.7 5.8 1.7 1.7" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m3.2 8.3 3 3 6.6-6.6" />
    </svg>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 7.2v4M8 4.8v.2" />
    </svg>
  );
}

export function WarningIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M8 2.1 14.1 13H1.9Z" />
      <path d="M8 6.1v3.2M8 11.5v.2" />
    </svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3 4.5h10M6 4.5V3h4v1.5M4.4 4.5l.7 8.2h5.8l.7-8.2M6.7 7v3.2M9.3 7v3.2" />
    </svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M5.5 3.8 12 8l-6.5 4.2Z" />
    </svg>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M6.4 9.6 9.6 6.4" />
      <path d="M5.2 11.2 4 12.4a2.4 2.4 0 0 1-3.4-3.4L2.8 6.8a2.4 2.4 0 0 1 3.4 0" transform="translate(1.5 -0.2) scale(0.9)" />
      <path d="m10.4 4.8 1.2-1.2a2.4 2.4 0 0 1 3.4 3.4l-2.2 2.2a2.4 2.4 0 0 1-3.4 0" transform="translate(-1.5 0.2) scale(0.9)" />
    </svg>
  );
}

export function UnlinkIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="m6.2 5.1 1.5-1.5a2.6 2.6 0 0 1 3.7 3.7L9.9 8.8" />
      <path d="m9.8 10.9-1.5 1.5a2.6 2.6 0 0 1-3.7-3.7l1.5-1.5" />
      <path d="M3 3.2 3.6 4M13 12.8l.6.8M13 3.2 12.4 4M3 12.8l-.6.8" />
    </svg>
  );
}

export function ExternalIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M9.5 2.5h4v4M13.5 2.5 7.8 8.2" />
      <path d="M11.5 9.5v4h-9v-9h4" />
    </svg>
  );
}

export function PageIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4 2.5h5l3 3v8H4Z" />
      <path d="M9 2.5v3h3M6 8h4M6 10.2h4" />
    </svg>
  );
}
