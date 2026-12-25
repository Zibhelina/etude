// Match each destination's content, since even an unknown URL can render the Decks shell.
export const routes = {
  start: "Save & study",
  "?library=1": "New deck",
  courses: "Structured courses, built for deep mastery",
  games: "3D Living Worlds",
  archive: "Decks you archive appear here.",
  browse: "No cards yet",
  stats: "Your progress starts with one review.",
  notes: "Write your first note.",
  agenda: "New event",
  calendar: "New event",
  types: "Basic",
  settings: "Account & Sync",
  more: "Help",
  market: "Can't reach the Market.",
  study: "All done for now",
  watch: "Nothing to watch",
  agents: "Connect an AI to start chatting",
  etudex: "Connect an AI to start chatting",
  ask: "Connect an AI to start chatting",
};

export const phoneRoutes = {
  ...routes,
  start: "Welcome",
  "?library=1": "Ready for your first deck",
  courses: "Structured courses, built for deep mastery",
  notes: "Notebook",
  agenda: "Dial",
  calendar: "Dial",
  settings: "Appearance",
  agents: "Connect an AI to start chatting",
  etudex: "Connect an AI to start chatting",
  ask: "Connect an AI to start chatting",
};

export const routeText = (route, phone) => (phone ? phoneRoutes : routes)[route];
