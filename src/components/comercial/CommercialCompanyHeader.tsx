"use client";

import Image from "next/image";
import { COMMERCIAL_COMPANY_PROFILE } from "@/lib/comercial/company-profile";

export function CommercialCompanyHeader() {
  return (
    <div
      className="doc-company"
      aria-label={`Dados da empresa ${COMMERCIAL_COMPANY_PROFILE.name}`}
    >
      <Image
        src={COMMERCIAL_COMPANY_PROFILE.logoPath}
        alt={COMMERCIAL_COMPANY_PROFILE.name}
        width={503}
        height={503}
        className="doc-company__logo"
      />
      <div className="doc-company__info">
        <strong className="doc-company__name">
          {COMMERCIAL_COMPANY_PROFILE.name}
        </strong>
        <span className="doc-company__meta">
          {COMMERCIAL_COMPANY_PROFILE.address}
        </span>
        <span className="doc-company__meta">
          Celular: {COMMERCIAL_COMPANY_PROFILE.phone}
        </span>
      </div>
    </div>
  );
}

