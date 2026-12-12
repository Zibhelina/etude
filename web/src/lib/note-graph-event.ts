export const NOTE_GRAPH_EVENT = "etude:note-graph";
export const openNoteGraph = () => window.dispatchEvent(new Event(NOTE_GRAPH_EVENT));
