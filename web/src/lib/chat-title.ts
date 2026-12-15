/** Shorten only generated titles. Keep the original for search, rename and the tooltip. */
export function sidebarChatTitle(title: string, autoTitle: boolean): string {
  if (!autoTitle || !/^https?:\/\//i.test(title)) return title;
  const github = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/(issues|pull)\/(\d+)\/?(?:[?#]\S*)?(?=\s|$)/i;
  return title.replace(github, (_, owner, repo, kind, number) =>
    `${kind.toLowerCase() === "pull" ? "PR " : ""}#${number} · ${owner}/${repo}`,
  );
}
