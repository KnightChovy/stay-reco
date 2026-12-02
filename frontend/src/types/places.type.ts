/** One suggestion of `GET /api/places/autocomplete` (the Next route that proxies VietMap Autocomplete v4). */
export type PlaceSuggestion = {
  /** VietMap `ref_id`, stable enough to key a list. */
  id: string;
  /** The place itself, e.g. "Bà Nà Hills" or "Phố cổ Hội An". */
  name: string;
  /** Its ward and province, e.g. "Xã Bà Nà, Thành Phố Đà Nẵng". */
  address: string;
  /** The province or centrally-run city without its prefix, e.g. "Đà Nẵng"; null when VietMap gives none. */
  province: string | null;
};

/** Error body of the route: no key configured, or VietMap refused (quota, service not enabled, down). */
export type PlacesErrorCode = "PLACES_UNCONFIGURED" | "PLACES_UNAVAILABLE" | "VALIDATION_ERROR";
