// The three ways to pick a study area, in the order they appear. Labels are plain words; the hover hint says how to use each.
export const SELECTION_MODES = [
  { id: "corridor", label: "Street Corridor", hint: "Click along one or more streets to draw a line; collisions near the line are selected. Double-click to finish." },
  { id: "polygon",  label: "Custom Area",     hint: "Click points on the map to outline any shape; double-click to close it." },
  { id: "radius",   label: "Point Radius",    hint: "Click the map or search an address; collisions within the chosen distance are selected." },
];
export const DEFAULT_SELECTION_MODE = "corridor";
