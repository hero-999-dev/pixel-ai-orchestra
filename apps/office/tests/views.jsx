// Static component checks use the production React tree and the actual Pomo artwork.
// No renderer process, account credentials or microphone are needed.
import { renderToStaticMarkup } from 'react-dom/server'
import { AppContext } from '../renderer/common.jsx'
import { Guide } from '../renderer/guide.jsx'
import { AuditEvidence } from '../renderer/evidence.jsx'
import { ProjectMemory, Performance, DecisionSummary } from '../renderer/smart.jsx'
import { ForecastResult } from '../renderer/forecast.jsx'
import { OfficeQueue } from '../renderer/queue.jsx'
import { HistoryEntry } from '../renderer/history.jsx'
import { Answer } from '../renderer/answer.jsx'
import { ActivityRow, LiveReply } from '../renderer/person.jsx'
import { MessageBox } from '../renderer/console.jsx'
import { Chat } from '../renderer/chat.jsx'
import { Overlays } from '../renderer/overlays.jsx'
import { Opinion } from '../renderer/discussion.jsx'
export { discussionRows, discussionProgress, enterKey } from '../renderer/discussion.jsx'
import { Top, Rail, Floor } from '../renderer/floor.jsx'
import { Team, Person, Rules, SettingsView, QuotaRows, RestAsk } from '../renderer/team.jsx'
import { Breakdown, ComputerUse, MeterChart, NestedUsage, RunUsage, Performance as Efficiency } from '../renderer/analytics.jsx'
import { chartSelection } from '../lib/trends.mjs'
import { setLanguage } from '../lib/i18n.mjs'
const noop = () => {}
export function draw(which, s, args = {}) {
  const ui = setLanguage(args.ui || s.general.ui)
  const p = s.projects.find((x) => x.id === s.current),
    j = s.job
  const context = {
    s: { ...s, general: { ...s.general, ui } },
    j,
    p,
    now: Date.now(),
    open: noop,
    close: noop,
    go: noop,
    choose: noop,
    act: noop,
    api: noop,
    painted: noop,
    tab: args.tab || 'office',
    setWide: noop,
    chat: true,
    rail: true,
    safe: noop,
    analysisMemory: { current: {} },
    drafts: args.drafts || new Map(),
    analyze: noop,
    skipDecision: args.skipDecision || {},
    setSkipDecision: noop,
    ...args.context,
  }
  const data = args.data,
    colors = new Map()
  if (data)
    data.groups[data.split]
      .slice(0, 5)
      .forEach((row, i) => colors.set(row.id, { i, label: row.title, color: '#33ccaa' }))
  const parts = {
    efficiency: () => <Efficiency data={data} />,
    audit: () => <AuditEvidence />,
    team: () => <Team close={noop} />,
    activity: () => <ActivityRow {...args} />,
    reply: () => <LiveReply now={Date.now()} {...args} />,
    messageBox: () => <MessageBox locked {...args} />,
    memory: () => <ProjectMemory {...args} close={noop} />,
    performance: () => <Performance {...args} close={noop} />,
    decision: () => <DecisionSummary choice={args.choice} />,
    office: () => (
      <>
        <Top />
        <Rail />
        <Floor />
        <Chat />
      </>
    ),
    queue: () => <OfficeQueue />,
    history: () => <HistoryEntry entry={args.row} grouped onThread={noop} />,
    answer: () => <Answer text={args.text} />,
    guide: () => <Guide close={noop} />,
    forecast: () => <ForecastResult plan={args.plan} />,
    person: () => <Person close={noop} id={args.id} />,
    rules: () => <Rules close={noop} />,
    delivery: () => <Overlays name="delivery" close={noop} />,
    details: () => <Overlays name="details" close={noop} />,
    revision: () => <Overlays name="revision" close={noop} />,
    opinion: () => <Opinion m={args.m} />,
    settings: () => <SettingsView close={noop} />,
    quotas: () => <QuotaRows q={args.q} />,
    restAsk: () => <RestAsk />,
    chart: () => (
      <MeterChart
        data={data}
        colors={colors}
        selection={chartSelection(data.trends, args.metric)}
        onMetric={noop}
        setBucket={noop}
        bucket={args.bucket || ''}
      />
    ),
    breakdown: () => (
      <Breakdown data={data} split={data.split} setSplit={noop} colors={colors} filter={{}} change={noop} />
    ),
    computer: () => <ComputerUse data={data} tokens={args.tokens} />,
    nested: () => <NestedUsage row={args.row} kind={args.kind} focus={noop} />,
    runUsage: () => <RunUsage compact={!!args.compact} />,
  }
  return renderToStaticMarkup(<AppContext.Provider value={context}>{parts[which]()}</AppContext.Provider>)
}
