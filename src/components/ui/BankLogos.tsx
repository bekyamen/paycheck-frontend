import React from "react";

interface LogoProps {
  size?: number | string;
  className?: string;
  style?: React.CSSProperties;
  badge?: boolean;
}

interface BrandImageLogoProps extends LogoProps {
  src: string;
  fallbackSrc: string;
  alt: string;
  circular?: boolean;
}

function BrandImageLogo({
  src,
  fallbackSrc,
  alt,
  circular = false,
  size = 24,
  className,
  style,
  badge = false,
}: BrandImageLogoProps) {
  const dim = typeof size === "number" ? `${size}px` : size;
  const img = (
    <img
      src={src}
      alt={alt}
      className={className}
      style={{
        width: dim,
        height: dim,
        objectFit: "contain",
        display: "inline-block",
        verticalAlign: "middle",
        flexShrink: 0,
        ...(circular ? { borderRadius: "50%" } : {}),
        ...style,
      }}
      onError={(e) => {
        const target = e.currentTarget;
        if (!target.src.endsWith(fallbackSrc)) {
          target.src = fallbackSrc;
        }
      }}
    />
  );

  if (badge) {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          background: "rgba(255, 255, 255, 0.08)",
          borderRadius: "8px",
          padding: "3px",
        }}
      >
        {img}
      </span>
    );
  }

  return img;
}

/**
 * Official Commercial Bank of Ethiopia (CBE) Brand Logo
 * Uses the user-provided official CBE gold spiral medallion emblem.
 */
export function CbeLogo(props: LogoProps) {
  return (
    <BrandImageLogo
      src="/images/cbe-logo.png"
      fallbackSrc="/images/cbe-logo-original.png"
      alt="Commercial Bank of Ethiopia (CBE)"
      {...props}
    />
  );
}

/**
 * Official Telebirr Brand Logo
 * Uses the user-provided official Ethio Telecom / Telebirr blue emblem.
 */
export function TelebirrLogo(props: LogoProps) {
  return (
    <BrandImageLogo
      src="/images/telebirr-logo.png"
      fallbackSrc="/images/telebirr-logo-original.jpg"
      alt="Telebirr"
      {...props}
    />
  );
}

/**
 * Official Awash Bank Brand Emblem
 */
export function AwashLogo(props: LogoProps) {
  return (
    <BrandImageLogo
      src="/images/awash-logo.png"
      fallbackSrc="/images/awash-logo-original.jpg"
      alt="Awash Bank"
      circular
      {...props}
    />
  );
}

/**
 * Official Bank of Abyssinia (BOA) Brand Emblem
 */
export function BoaLogo(props: LogoProps) {
  return (
    <BrandImageLogo
      src="/images/boa-logo.png"
      fallbackSrc="/images/boa-logo-original.png"
      alt="Bank of Abyssinia (BOA)"
      {...props}
    />
  );
}

export function DashenLogo({ size = 24, className, style }: LogoProps) {
  const dim = typeof size === "number" ? `${size}px` : size;
  return (
    <span
      className={className}
      aria-label="Dashen Bank"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: dim,
        height: dim,
        borderRadius: "50%",
        background: "linear-gradient(135deg, #1d4ed8, #0f172a)",
        border: "1px solid rgba(96, 165, 250, 0.55)",
        color: "#f8fafc",
        fontSize: typeof size === "number" ? `${Math.max(10, Math.round(size * 0.48))}px` : "12px",
        fontWeight: 800,
        flexShrink: 0,
        verticalAlign: "middle",
        ...style,
      }}
    >
      D
    </span>
  );
}

export function CbeBirrLogo({ size = 24, className, style }: LogoProps) {
  const dim = typeof size === "number" ? `${size}px` : size;
  return (
    <span
      className={className}
      aria-label="CBE Birr"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: dim,
        height: dim,
        borderRadius: "50%",
        background: "linear-gradient(135deg, #10b981, #065f46)",
        border: "1px solid rgba(52, 211, 153, 0.55)",
        color: "#f8fafc",
        fontSize: typeof size === "number" ? `${Math.max(9, Math.round(size * 0.4))}px` : "10px",
        fontWeight: 800,
        flexShrink: 0,
        verticalAlign: "middle",
        ...style,
      }}
    >
      CB
    </span>
  );
}

/**
 * Universal Bank Logo switcher component
 */
export function BankLogo({
  bank,
  size = 24,
  className,
  style,
  badge = false,
}: {
  bank: string | null | undefined;
  size?: number | string;
  className?: string;
  style?: React.CSSProperties;
  badge?: boolean;
}) {
  const upper = String(bank || "").trim().toUpperCase();
  if (upper === "TELEBIRR" || upper === "TELE_BIRR") {
    return <TelebirrLogo size={size} className={className} style={style} badge={badge} />;
  }
  if (upper === "CBE_BIRR" || upper === "CBEBIRR" || upper === "CBE BIRR") {
    return <CbeBirrLogo size={size} className={className} style={style} />;
  }
  if (upper === "CBE") {
    return <CbeLogo size={size} className={className} style={style} badge={badge} />;
  }
  if (upper === "AWASH" || upper === "AWASH BANK") {
    return <AwashLogo size={size} className={className} style={style} badge={badge} />;
  }
  if (upper === "DASHEN" || upper === "DASHEN BANK") {
    return <DashenLogo size={size} className={className} style={style} />;
  }
  if (upper === "BOA" || upper === "ABYSSINIA" || upper === "BANK OF ABYSSINIA") {
    return <BoaLogo size={size} className={className} style={style} badge={badge} />;
  }

  // Fallback generic bank icon
  const dim = typeof size === "number" ? `${size}px` : size;
  return (
    <svg
      width={dim}
      height={dim}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#60a5fa"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ display: "inline-block", verticalAlign: "middle", flexShrink: 0, ...style }}
      aria-label={bank || "Bank"}
    >
      <path d="M3 10h18M5 10v8M10 10v8M14 10v8M19 10v8M2 20h20M12 3l10 5H2l10-5z" />
    </svg>
  );
}
