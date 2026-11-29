import { Pressable, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { OfficeStyles } from "./styles.js";
import { Text } from "./text.js";
import { useT } from "./ui-language.js";

interface LaneTitleProps {
  title: string;
  count: number;
  /** Needs you's name is in the warning colour: the one lane that waits for the owner. */
  needs?: boolean;
  styles: OfficeStyles;
}

/** "To do 3": the name at weight 500, the count beside it, muted. */
function LaneTitle({ title, count, needs = false, styles }: LaneTitleProps) {
  return (
    <View style={styles.laneTitle}>
      <Text style={needs ? styles.laneNeedsTitle : styles.lobbyHeading}>{title}</Text>
      <Text style={styles.laneCount}>{String(count)}</Text>
    </View>
  );
}

/** A section's heading with its count, read out as "To do, 3" rather than run together. */
export function CountHeading(props: LaneTitleProps) {
  const t = useT();
  return (
    <View accessibilityRole="header" accessibilityLabel={t(`${props.title}, ${props.count}`)}>
      <LaneTitle {...props} />
    </View>
  );
}

interface FoldHeadingProps extends LaneTitleProps {
  open: boolean;
  onToggle(): void;
}

/** A section's heading that folds it: the chevron, the name and the count are one button. */
export function FoldHeading({ open, onToggle, ...title }: FoldHeadingProps) {
  const t = useT();
  const { styles } = title;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(`${title.title}, ${title.count}`)}
      aria-expanded={open}
      onPress={onToggle}
      style={styles.kanbanFold}
    >
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={16} color={styles.iconColor} />
      <LaneTitle {...title} />
    </Pressable>
  );
}
