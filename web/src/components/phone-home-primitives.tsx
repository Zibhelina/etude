// Medium-authentic v2 primitives for Etude Home (open canvas first, max 1 filled surface per screen).
// Pure editorial typography, static bundled artwork, and crisp hairline rules.
export { type PhoneHomeModuleId, type PhoneHomeModuleSize, type PhoneHomeFlashcardsView, type PhoneHomeAgendaView, type PhoneHomeNotebookView, type PhoneHomeEtudexView, type PhoneHomeCaptureView, type PhoneHomeModuleView, type PhoneHomeViewOption, PHONE_HOME_VIEW_OPTIONS, type PhoneHomeModule, DEFAULT_PHONE_HOME_MODULES, defaultViewForModule, sizeForModuleView, readPhoneHomeModules, writePhoneHomeModules } from "./phone-home/layout";
export { PhoneSectionViewPicker } from "./phone-home/view-picker";
export { DeckArtImage, HomeMark, HomeBreakdown, HomeEmblem, useRelativeEdited } from "./phone-home/shared";
export { type HomePathRow, HomePathList, HomeTopBar, HomeLoadingSkeleton, HomeErrorBlock } from "./phone-home/chrome";
export { HomeShowcaseRibbon } from "./phone-home/showcase";
export { HomeCoverShelf } from "./phone-home/market-shelf";
export { HomeDeckCarousel } from "./phone-home/deck-carousel";
export { PhoneNotebookRail } from "./phone-home/notebook";
export { PhoneAgendaModule } from "./phone-home/agenda";
export { PhoneEtudexModule, PhoneQuickCaptureModule } from "./phone-home/ask-capture";
export { CustomizeTodaySheet } from "./phone-home/customize-sheet";
