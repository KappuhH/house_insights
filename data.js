// Verdiepingen en principedetails.
// Positie van een bolletje (x, y) is in procenten van de breedte/hoogte van de plattegrond.
// Tip: open de site met ?edit in de URL en klik op de tekening om de coördinaten te zien.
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
      }
    ]
  },
  {
    id: "eerste-verdieping",
    name: "1e verdieping",
    image: "assets/plattegronden/eerste-verdieping.png",
    details: []
  },
  {
    id: "tweede-verdieping",
    name: "2e verdieping (zolder)",
    image: "assets/plattegronden/tweede-verdieping.png",
    details: []
  }
];
