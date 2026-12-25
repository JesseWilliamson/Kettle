// Only the installed app and standalone offline file support local providers.
export const webChat =
  typeof location !== "undefined" && /^https?:$/.test(location.protocol);
