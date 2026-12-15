export type NormalizedCompany = {
  providerKey: string;
  name: string;
  companyNumber?: string | null;
  status?: string | null;
  type?: string | null;
  incorporationDate?: string | null;
  sicCodes: string[];
  locality?: string | null;
  region?: string | null;
  postcode?: string | null;
  country?: string | null;
  website?: string | null;
  sector?: string | null;
  employeeCount?: number | null;
  description?: string | null;
  sourceUrl: string | null;
  raw?: unknown;
};

export type NormalizedSignal = {
  providerKey: string;
  externalId?: string | null;
  companyName?: string | null;
  companyNumber?: string | null;
  title: string;
  description?: string | null;
  sourceUrl: string | null;
  sourcePublisher: string | null;
  publishedAt?: Date | null;
  eventDate?: Date | null;
  deadline?: Date | null;
  statedValue?: string | null;
  categoryHint?: string | null;
  isOfficialProcurementNotice?: boolean;
  isCompanyAnnouncement?: boolean;
  sourceReliability: "official" | "reputable" | "aggregated" | "user";
  buyerSector?: string | null;
  raw?: unknown;
};

export type NormalizedOfficer = {
  name: string;
  role: string;
  occupation?: string | null;
  appointedOn?: string | null;
  resignedOn?: string | null;
  sourceUrl: string;
};
