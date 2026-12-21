// Verdiepingen en principedetails.
// Positie van een bolletje (x, y) is in procenten van de breedte/hoogte van de plattegrond.
// Tip: open de site met ?edit in de URL en klik op de tekening om de coördinaten te zien.
// Gevelopbouw: zichtbaar op alle verdiepingen (Multitherm niet op zolder).
const GEVEL_DETAILS = [
  {
    number: 2,
    x: 70.9,
    y: 69.6,
    title: "Gevelopbouw – Agepan DWD protect 16 mm",
    description:
      "Buitenisolatie: kalkstuc op Agepan DWD protect 16 mm, STEICO joist SJ45 × 240 mm met " +
      "ingeblazen houtvezelisolatie, Intello, metselwerk 100 mm en leemstuc. Horizontale doorsnede, schaal 1:5.",
    image: "assets/details/gevel-agepan-dwd-16.png",
    pdf: "assets/details/gevel_agepan_dwd_16.pdf"
  },
  {
    number: 3,
    x: 58.5,
    y: 87.7,
    title: "Gevelopbouw – Gutex Multitherm 60 mm",
    description:
      "Buitenisolatie: kalkstuc op Gutex Multitherm 60 mm, STEICO joist SJ45 × 240 mm met " +
      "ingeblazen houtvezelisolatie, Intello, metselwerk 100 mm en leemstuc. Horizontale doorsnede, schaal 1:5.",
    image: "assets/details/gevel-gutex-multitherm-60.png",
    pdf: "assets/details/gevel_gutex_multitherm_60.pdf"
  }
];

window.FLOORS = [
  {
    id: "begane-grond",
    name: "Begane grond",
    image: "assets/plattegronden/begane-grond.png",
    details: [
      {
        number: 1,
        x: 41.56,
        y: 81.2,
        title: "Houten vloer op strijkbalk",
        description:
          "STEICO joist SJ 90 × 240 mm elastisch opgelegd op strijkbalk 75 × 200 mm, " +
          "met chemische ankers bevestigd aan de funderingsmuur. Principedetail PD-02, schaal 1:5.",
        image: "assets/details/pd-02.png",
        pdf: "assets/details/PD-02_vloer_op_strijkbalk.pdf"
      },
      ...GEVEL_DETAILS
    ]
  },
  {
    id: "eerste-verdieping",
    name: "1e verdieping",
    image: "assets/plattegronden/eerste-verdieping.png",
    details: [...GEVEL_DETAILS]
  },
  {
    id: "tweede-verdieping",
    name: "2e verdieping (zolder)",
    image: "assets/plattegronden/tweede-verdieping.png",
    // Multitherm (nr. 3) niet op zolder.
    details: GEVEL_DETAILS.filter((d) => d.number !== 3)
  }
];
