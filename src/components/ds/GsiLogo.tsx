import Image from "next/image";

interface GsiLogoProps {
  /**
   * - "on-dark": usa gsi-logo-branca.png (ex.: sidebar escura)
   * - "on-light": usa gsi-logo-preta.png
   * - "auto": alterna entre preta (claro) e branca (escuro) via [data-theme]
   */
  surface?: "on-dark" | "on-light" | "auto";
  className?: string;
  alt?: string;
}

export function GsiLogo({
  surface = "auto",
  className = "",
  alt = "GSI — Gestão Inteligente",
}: GsiLogoProps) {
  const classes = className ? `gsi-logo ${className}` : "gsi-logo";

  if (surface === "on-dark") {
    return (
      <span className={classes}>
        <Image
          src="/brand/gsi-logo-branca.png"
          alt={alt}
          width={1216}
          height={917}
          priority
          className="gsi-logo__img"
        />
      </span>
    );
  }

  if (surface === "on-light") {
    return (
      <span className={classes}>
        <Image
          src="/brand/gsi-logo-preta.png"
          alt={alt}
          width={1240}
          height={923}
          priority
          className="gsi-logo__img"
        />
      </span>
    );
  }

  return (
    <span className={classes}>
      <Image
        src="/brand/gsi-logo-preta.png"
        alt={alt}
        width={1240}
        height={923}
        priority
        className="gsi-logo__img gsi-logo__img--on-light"
      />
      <Image
        src="/brand/gsi-logo-branca.png"
        alt={alt}
        width={1216}
        height={917}
        priority
        className="gsi-logo__img gsi-logo__img--on-dark"
      />
    </span>
  );
}

