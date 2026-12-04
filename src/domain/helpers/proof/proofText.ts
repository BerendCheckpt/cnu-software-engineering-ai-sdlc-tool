/** The text a proof is searched and ranked by: its title, tags and body, the same everywhere. */
export function proofText(content: { title: string; tags: readonly string[]; body: string }): string {
  return `${content.title}\n${content.tags.join(" ")}\n${content.body}`;
}
