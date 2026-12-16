// Shared side elevation for the simulator, comparison and hand-placement guide.
// The front wheel is to the right. Coordinates are relative to the near wrist.
export const dropBar = {
  clamp: { x: -28, y: 64 },
  tape: "M-28 64 C4 63 36 62 53 82 C80 114 51 157 11 171 Q-13 180 -54 181",
  hood: "M4 52 Q15 42 44 40 C74 38 84 29 91 10 Q95 -1 108 3 L122 9 Q132 14 129 29 L118 66 Q113 79 97 79 L71 78 Q60 78 50 71 L9 66 Z",
  lever:
    "M96 61 Q113 55 119 71 C125 104 100 128 101 149 Q102 161 94 162 Q84 163 85 148 C84 129 102 104 96 83 L89 73Z",
  glove:
    "M-27 6 L9 -27 C22 -20 32 -14 51 -11 Q78 -8 91 5 L102 23 Q106 34 92 41 L72 52 L58 72 Q54 80 44 76 L28 55 Q10 47 4 32Z",
  cuff: "M-27 6 L9 -27 L24 -18 L-12 19Z",
  panel: "M-3 25 L28 -16 Q42 -9 62 -7 L51 11 Q21 12 9 36Z",
  fingers: [
    "M84 10 Q112 19 125 39 L131 66 Q130 78 118 72 L109 49 L83 32Z",
    "M69 28 Q95 35 102 49 L97 80 Q92 90 83 82 L84 59 L64 49Z",
    "M54 40 L82 55 L79 82 Q72 92 64 81 L64 66 L48 59Z",
    "M39 49 L61 64 L60 79 Q55 88 47 80 L31 61Z",
  ],
};
export const dropGrip =
  "Rest your palms on the brake hoods. Cradle each raised hood between thumb and index finger.";
