/** Units and dates in served sentences, spelled out: "63 ha in c. 1990" reads "63 hectares around
 *  1990". Figures are never touched. */
export function plainText(text: string): string {
  return text
    .replace(/\bin c\. (\d{4})/g, "around $1")
    .replace(/\bc\. (\d{4})/g, "around $1")
    .replace(/(\d) ha\b/g, "$1 hectares");
}

/** "Ward 104 Kondapur" as a name and a ward number. */
export function splitWard(name: string): { title: string; ward: string | null } {
  const m = /^(Ward \d+)\s+(.+)$/.exec(name);
  return m ? { title: m[2]!, ward: m[1]! } : { title: name, ward: null };
}
