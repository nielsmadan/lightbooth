import { Icon, type IconName } from "./Icon";

const SIZES = { small: 16, medium: 18, large: 26 } as const;

export function IconTile({ name, size = "medium" }: { name: IconName; size?: keyof typeof SIZES }) {
  return (
    <span className="ui-tile" data-size={size}>
      <Icon name={name} size={SIZES[size]} />
    </span>
  );
}
