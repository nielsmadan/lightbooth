import { When } from "./When";

interface SessionNameProps {
  name: string;
  startedAt: string | null;
  now: number;
}

export function SessionName({ name, startedAt, now }: SessionNameProps) {
  if (startedAt === null) return name;
  return (
    <>
      {name} · <When before="started " at={startedAt} now={now} />
    </>
  );
}
