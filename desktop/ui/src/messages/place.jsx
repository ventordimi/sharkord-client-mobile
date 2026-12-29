// where someone is. an account of a plugin has a sign, a server its name
export const Place = ({ server, note }) => (
  <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
    {server?.isOfPlugin && (
      <img src={server.iconUrl} alt="" className="size-3.5 shrink-0 rounded" />
    )}
    <span className="truncate">{note ?? server?.name}</span>
  </span>
);
