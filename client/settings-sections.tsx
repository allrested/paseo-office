import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "./text.js";
import { useT } from "./ui-language.js";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { SECTIONS, takeSection, watchSections, type Section } from "./section-request.js";
import type { OfficeStyles } from "./styles.js";

const icons = {
  Appearance: "Palette",
  Teams: "UsersRound",
  Automation: "CalendarClock",
  "Privacy and safety": "ShieldCheck",
  Services: "Plug",
};
export const settingsLayout = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  /** A dialog's body that holds the sections: they fill it and scroll inside it. */
  body: { flex: 1, minHeight: 0, padding: 0, gap: 0 },
  /** A phone's tab: the icon over its name. */
  tabStacked: {
    // Said outright: the button's own style is a row, and a row cut the long names shorter still.
    flexDirection: "column",
    gap: 2,
    paddingVertical: 6,
  },
  /** A phone's page: room under the last field, so it clears the home bar. */
  pagePhone: { padding: 18, paddingBottom: 32, gap: 20 },
  /** The row of tabs: one that does not fit takes the next line, so no name is cut. */
  nav: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  /**
   * As wide as its name, plus an equal share of what is left of its line: equal tabs gave the
   * longest names less than they need at every width.
   */
  tab: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 4,
    minHeight: 44,
    borderRadius: 8,
  },
  page: { padding: 18, gap: 20 },
  /** A notice under the tabs: in line with the page's fields. */
  notice: { paddingHorizontal: 18, paddingTop: 12 },
  block: { gap: 10 },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
});

function SectionButton({
  section,
  active,
  select,
  stacked,
  styles,
}: {
  section: Section;
  active: boolean;
  select(section: Section): void;
  stacked: boolean;
  styles: OfficeStyles;
}) {
  const press = useCallback(() => select(section), [select, section]);
  // The host's Pressable and View are not the office's Text: their names are translated here.
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(section)}
      aria-pressed={active}
      onPress={press}
      style={StyleSheet.compose(
        active ? styles.sidebarButtonActive : styles.workspaceAction,
        stacked ? [settingsLayout.tab, settingsLayout.tabStacked] : settingsLayout.tab,
      )}
    >
      <Icon
        name={icons[section]}
        size={16}
        color={active ? styles.workspaceAccent : styles.iconColor}
      />
      <Text style={styles.sidebarButtonText}>{section}</Text>
    </Pressable>
  );
}

export function SettingsSections({
  appearance,
  teams,
  automation,
  privacy,
  services,
  notice,
  bounded = false,
  styles,
}: {
  /**
   * In a dialog, on a phone's sheet or a wide screen: the tabs stay and the chosen section
   * scrolls under them. The settings screen scrolls as a whole and leaves it false.
   */
  bounded?: boolean;
  appearance: ReactNode;
  teams: ReactNode;
  automation: ReactNode;
  privacy: ReactNode;
  services: ReactNode;
  /** Shown under the tabs whatever the section, outside its scroll. It brings its own padding. */
  notice?: ReactNode;
  styles: OfficeStyles;
}) {
  const t = useT();
  const [section, select] = useState<Section>("Appearance");
  useEffect(() => {
    const asked = takeSection();
    if (asked !== null) select(asked);
    return watchSections(select);
  }, []);
  // Five tabs with an icon beside each name do not fit a phone's width.
  const stacked = useWindowDimensions().width < 520;
  const pages = {
    Appearance: appearance,
    Teams: teams,
    Automation: automation,
    "Privacy and safety": privacy,
    Services: services,
  };
  const contentStyle = bounded ? settingsLayout.fill : undefined;
  const pageStyle = stacked ? settingsLayout.pagePhone : settingsLayout.page;
  const content = SECTIONS.map((name) => (
    <View key={name} style={name !== section ? styles.hidden : contentStyle}>
      {bounded ? (
        <ScrollView
          style={settingsLayout.fill}
          contentContainerStyle={pageStyle}
          keyboardShouldPersistTaps="handled"
        >
          {pages[name]}
        </ScrollView>
      ) : (
        <View style={settingsLayout.page}>{pages[name]}</View>
      )}
    </View>
  ));
  return (
    <View style={bounded ? settingsLayout.fill : undefined}>
      <View
        role="group"
        aria-label={t("Settings sections")}
        style={StyleSheet.compose(settingsLayout.nav, {
          borderBottomColor: styles.sidebarButton.borderColor,
        })}
      >
        {SECTIONS.map((name) => (
          <SectionButton
            key={name}
            section={name}
            active={section === name}
            select={select}
            stacked={stacked}
            styles={styles}
          />
        ))}
      </View>
      {notice}
      {content}
    </View>
  );
}
