import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { useTranslation } from "react-i18next"
import type { Agent, FileEntry, Skill } from "../../lib/sdk"
import { filterSkills, groupSkills, type SkillTier } from "../../lib/skills"

export type MentionPick =
  | { kind: "agent"; name: string; description?: string }
  | { kind: "skill"; skill: Skill; tier: SkillTier }
  | { kind: "file"; entry: FileEntry }

interface Props {
  /** Text typed after `@` (no whitespace, no `@`). */
  query: string
  skills: Skill[]
  skillsLoading: boolean
  skillsError: boolean
  agents: Agent[]
  isDark: boolean
  /** Fuzzy file search; v2 only. Omitted on v1 servers (no /api/fs/find). */
  searchFiles?: (query: string) => Promise<FileEntry[]>
  onSelect: (pick: MentionPick) => void
}

const MAX_AGENTS = 5
const MAX_SKILLS_IDLE = 10
const MAX_SKILLS_SEARCHING = 50
const MAX_FILES = 10
const FILE_SEARCH_DEBOUNCE_MS = 250

/**
 * The composer's `@` menu. One popover, four sections: agents, the project's
 * own skills, the shared skill library with the built-ins, and files. Skills
 * are discovered by the server per location; this component only groups and
 * filters them, and asks the client for file matches.
 */
export function MentionPopover({
  query,
  skills,
  skillsLoading,
  skillsError,
  agents,
  isDark,
  searchFiles,
  onSelect,
}: Props) {
  const { t } = useTranslation()
  const [files, setFiles] = useState<FileEntry[]>([])
  const [filesLoading, setFilesLoading] = useState(false)
  const requestSeq = useRef(0)
  const scrollRef = useRef<ScrollView>(null)

  // A narrower query must start at its first match, not at the offset left by
  // the previous result set (the device pass surfaced an open menu that landed
  // in the files section while the matching skills were above the fold).
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false })
  }, [query])

  // File results are server-ranked and debounced; a stale response is dropped
  // by sequence so a slow query cannot overwrite a newer one.
  useEffect(() => {
    if (!searchFiles) {
      setFiles([])
      setFilesLoading(false)
      return
    }
    const trimmed = query.trim()
    if (trimmed.length === 0) {
      setFiles([])
      setFilesLoading(false)
      return
    }
    const seq = ++requestSeq.current
    setFilesLoading(true)
    const timer = setTimeout(() => {
      searchFiles(trimmed)
        .then((entries) => {
          if (seq !== requestSeq.current) return
          setFiles(entries)
          setFilesLoading(false)
        })
        .catch(() => {
          if (seq !== requestSeq.current) return
          setFiles([])
          setFilesLoading(false)
        })
    }, FILE_SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query, searchFiles])

  const q = query.trim().toLowerCase()
  const agentRows = useMemo(
    () =>
      agents
        .filter((agent) => !agent.hidden)
        .filter(
          (agent) =>
            !q ||
            agent.name.toLowerCase().includes(q) ||
            (agent.description ?? "").toLowerCase().includes(q),
        )
        .slice(0, MAX_AGENTS),
    [agents, q],
  )
  const skillGroups = useMemo(() => groupSkills(filterSkills(skills, query)), [skills, query])
  const skillCount = skillGroups.reduce((total, group) => total + group.skills.length, 0)
  const skillLimit = query.trim() ? MAX_SKILLS_SEARCHING : MAX_SKILLS_IDLE
  const fileRows = files.slice(0, MAX_FILES)
  const empty = agentRows.length === 0 && skillCount === 0 && fileRows.length === 0

  return (
    <View style={[s.popover, isDark && s.popoverDark]} testID="mention-popover">
      <ScrollView ref={scrollRef} keyboardShouldPersistTaps="always" style={s.scroll}>
        {agentRows.length > 0 && (
          <Section title={t("chat.mentionPopover.agents")}>
            {agentRows.map((agent) => (
              <Row
                key={`agent-${agent.name}`}
                icon="person-outline"
                label={`@${agent.name}`}
                description={agent.description}
                isDark={isDark}
                onPress={() => onSelect({ kind: "agent", name: agent.name, description: agent.description })}
              />
            ))}
          </Section>
        )}

        {(skillsLoading || skillsError || skillCount > 0) && (
          <Section title={t("chat.mentionPopover.skills")}>
            {skillsLoading && (
              <View style={s.statusRow}>
                <ActivityIndicator size="small" color={isDark ? "#888888" : "#666666"} />
                <Text style={[s.statusText, isDark && s.metaDark]}>{t("chat.mentionPopover.loading")}</Text>
              </View>
            )}
            {!skillsLoading && skillsError && (
              <View style={s.statusRow}>
                <Ionicons name="alert-circle-outline" size={16} color="#f59e0b" />
                <Text style={[s.statusText, isDark && s.metaDark]}>{t("chat.mentionPopover.unavailable")}</Text>
              </View>
            )}
            {skillGroups.map((group) => {
              const visible = group.skills.slice(0, skillLimit)
              const hidden = group.skills.length - visible.length
              return (
                <View key={group.tier}>
                  <Text style={[s.subSection, isDark && s.metaDark]}>
                    {t(`chat.mentionPopover.tier.${group.tier}`)}
                  </Text>
                  {visible.map((skill) => (
                    <Row
                      key={`skill-${skill.id}`}
                      icon={
                        group.tier === "builtin"
                          ? "cube-outline"
                          : group.tier === "repo"
                            ? "folder-outline"
                            : "library-outline"
                      }
                      label={`@${skill.name}`}
                      description={skill.description}
                      badge={skill.autoinvoke === false ? t("chat.mentionPopover.manual") : undefined}
                      isDark={isDark}
                      onPress={() => onSelect({ kind: "skill", skill, tier: group.tier })}
                    />
                  ))}
                  {hidden > 0 && (
                    <Text style={[s.statusText, s.more, isDark && s.metaDark]}>
                      {t("chat.mentionPopover.more", { count: hidden })}
                    </Text>
                  )}
                </View>
              )
            })}
          </Section>
        )}

        {(fileRows.length > 0 || filesLoading) && (
          <Section title={t("chat.mentionPopover.files")}>
            {fileRows.map((entry) => (
              <Row
                key={`file-${entry.path}`}
                icon={entry.type === "directory" ? "folder-outline" : "document-outline"}
                label={`@${entry.path}`}
                isDark={isDark}
                onPress={() => onSelect({ kind: "file", entry })}
              />
            ))}
            {filesLoading && (
              <View style={s.statusRow}>
                <ActivityIndicator size="small" color={isDark ? "#888888" : "#666666"} />
                <Text style={[s.statusText, isDark && s.metaDark]}>{t("chat.mentionPopover.searchingFiles")}</Text>
              </View>
            )}
          </Section>
        )}

        {empty && !skillsLoading && (
          <View style={s.statusRow}>
            <Text style={[s.statusText, isDark && s.metaDark]}>{t("chat.mentionPopover.empty")}</Text>
          </View>
        )}
      </ScrollView>
    </View>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </View>
  )
}

function Row({
  icon,
  label,
  description,
  badge,
  isDark,
  onPress,
}: {
  icon: string
  label: string
  description?: string
  badge?: string
  isDark: boolean
  onPress: () => void
}) {
  return (
    <TouchableOpacity style={[s.item, isDark && s.itemDark]} onPress={onPress}>
      <Ionicons name={icon as any} size={18} color={isDark ? "#888888" : "#666666"} />
      <View style={s.textCol}>
        <Text style={[s.label, isDark && s.textWhite]} numberOfLines={1}>
          {label}
        </Text>
        {description && (
          <Text style={[s.desc, isDark && s.metaDark]} numberOfLines={1}>
            {description}
          </Text>
        )}
      </View>
      {badge && (
        <View style={[s.badge, isDark && s.badgeDark]}>
          <Text style={s.badgeText}>{badge}</Text>
        </View>
      )}
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  popover: {
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#e5e5e5",
    maxHeight: 260,
  },
  popoverDark: { backgroundColor: "#1a1a1a", borderTopColor: "#2a2a2a" },
  scroll: { paddingVertical: 4 },
  section: { paddingTop: 4 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    color: "#999999",
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 2,
  },
  subSection: {
    fontSize: 11,
    color: "#999999",
    paddingHorizontal: 16,
    paddingTop: 2,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  itemDark: {},
  textCol: { flex: 1 },
  label: { fontSize: 14, fontWeight: "600", color: "#0a0a0a" },
  textWhite: { color: "#ffffff" },
  desc: { fontSize: 12, color: "#999999", marginTop: 1 },
  metaDark: { color: "#666666" },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  statusText: { fontSize: 12, color: "#666666", flex: 1 },
  more: { paddingHorizontal: 16, paddingBottom: 4 },
  badge: {
    backgroundColor: "#f3e8ff",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeDark: { backgroundColor: "#2a1a3e" },
  badgeText: { fontSize: 10, color: "#8b5cf6", fontWeight: "600" },
})
