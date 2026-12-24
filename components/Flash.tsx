export function Flash({ msg, err }: { msg?: string; err?: string }) {
  if (err) return <div className="banner err" role="alert">{err}</div>;
  if (msg) return <div className="banner ok" role="status">{msg}</div>;
  return null;
}
