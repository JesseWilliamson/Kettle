// Sketches for tests, for the picture checks and for trying the app without
// Claude (lib/server/dev.ts).
export const sketches = {
  triangle: {
    alt: "A right-angled triangle: 5 m along the ground, a slope of 13 m, and an unknown height marked with a question mark.",
    sketch: `A = (0, 0); B = (5, 0); C = (0, 12)
line A B extend muted
line A C thick accent: ?
line C B: 13 m
line A B thick: 5 m
angle B A C
dot B`,
  },
  abc: {
    alt: "A right-angled triangle ABC with sides of 3, 4 and 5 cm and the angle θ at B.",
    sketch: `A = (0,0): A; B = (4,0): B; C = (0,3): C
polygon A B C
angle B A C
angle A B C: $\\theta$
line A B: 4 cm
line B C: 5 cm
line A C: 3 cm`,
  },
  incline: {
    alt: "A block on a slope of 30° with its weight down, the normal force away from the slope and friction up it.",
    sketch: `A = (0,0); B = (8,0); C = (8,4)
polygon A B C fill muted
angle C A B: $30^\\circ$
P = (4.6, 3.2)
dot P thick
arrow P P+(0,-3) red: $mg$
arrow P P+(2.6 at 116.6) blue: $N$
arrow P P+(1.5 at 26.6) green: $F_f$`,
  },
  numberline: {
    alt: "A number line from −3 to 7 with a jump of 3 from 2 to 5.",
    sketch: `numberline -3 7
dot (2,0) accent
arrow (2,0) (5,0) curved: +3
dot (5,0) open`,
  },
  boxes: {
    alt: "Sunlight gives energy to a leaf, which makes sugar and oxygen.",
    sketch: `box sun (0,0): Sunlight
box leaf (3,0): Leaf
box sugar (6,1): Sugar
box oxygen (6,-1): Oxygen
arrow sun leaf: energy
arrow leaf sugar
arrow leaf oxygen`,
  },
  circle: {
    alt: "A circle with centre O, two radii at a right angle, and the chord AB.",
    sketch: `O = (0,0): O; A = (3 at 20): A; B = (3 at 110): B
circle O 3
line O A: $r$
line O B
line A B accent thick: chord
angle A O B
dot O`,
  },
  cell: {
    alt: "A cell with its nucleus, mitochondria, cytoplasm and membrane named.",
    sketch: `ellipse (0,0) 6 4 fill green
circle (1,0.5) 1.6 fill purple
ellipse (-3,1.4) 0.9 0.5 fill orange
ellipse (-2.4,-1.8) 0.9 0.5 fill orange
label (1,0.5): Nucleus
label (-3,1.4): Mitochondrion
label (5.9,0): Cell membrane
label (-0.5,-2.6): Cytoplasm`,
  },
  circuit: {
    alt: "A 9 V battery, a switch, a 4 ohm resistor and a lamp in one loop.",
    sketch: `A = (0,0); B = (6,0); C = (6,4); D = (0,4)
battery A D: 9 V
switch D C: S
resistor C B: 4 Ω
lamp B A: Lamp`,
  },
  parabola: {
    alt: "The parabola y = x² − 1, which crosses the x-axis at −1 and 1.",
    sketch: `axes -3 3 -2 8
curve x^2 - 1 accent: $y = x^2 - 1$
dot (1, 0): (1, 0)
dot (-1, 0)`,
  },
  iso: {
    alt: "An isosceles triangle ABC with its height.",
    sketch: `A = (0,0): A; B = (4,0): B; C = (2,5): C
polygon A B C
line A C ticks 1
line B C ticks 1
angle C A B ticks 1
angle A B C ticks 1
line C mid(A,B) dashed muted: $h$`,
  },
  transversal: {
    alt: "Two parallel lines cut by a third, with the angles α and β where it crosses them.",
    sketch: `line (0,0) (8,0) extend: $m$
line (0,3) (8,3) extend: $n$
line (2,-1) (6,4) accent extend
P = (2.8,0); Q = (5.2,3)
angle (8,0) P Q: $\\alpha$
angle (8,3) Q (6,4): $\\beta$`,
  },
  fraction: {
    alt: "A bar of four parts, of which three are shaded.",
    sketch: `rect (0,0) (1,1) fill accent
rect (1,0) (2,1) fill accent
rect (2,0) (3,1) fill accent
rect (3,0) (4,1)
text (2,1.5): $\\frac{3}{4}$ of the bar`,
  },
  cycle: {
    alt: "The water cycle: evaporation, condensation, rain and collection.",
    sketch: `box water (0,2): Evaporation
box cloud (3,4): Condensation
box rain (6,2): Rain
box sea (3,0): Collection
arrow water cloud curved
arrow cloud rain curved
arrow rain sea curved
arrow sea water curved`,
  },
  market: {
    alt: "Demand falling and supply rising with quantity, crossing at the balance.",
    sketch: `axes 0 10 0 10: Quantity, Price
curve 9 - 0.8*x from 0.5 to 9.5 accent: Demand
curve 1 + 0.8*x from 0.5 to 9.5 red: Supply
E = (5,5)
line (0,5) E (5,0) dashed muted
dot E: Balance`,
  },
  vectors: {
    alt: "The vectors a and b and their sum along the diagonal of a parallelogram.",
    sketch: `O = (0,0); A = (4,1); B = (1,3)
arrow O A blue: $\\vec{a}$
arrow O B red: $\\vec{b}$
arrow O A+(1,3) thick: $\\vec{a}+\\vec{b}$
line A A+(1,3) dashed muted
line B A+(1,3) dashed muted`,
  },
  similar: {
    alt: "Two similar right-angled triangles, 3 by 2 and 4.5 by an unknown x.",
    sketch: `A=(0,0); B=(3,0); C=(3,2); D=(4.5,0); E=(9,0); F=(9,3)
polygon A B C
polygon D E F
line A B: 3
line B C: 2
line D E: 4.5
line E F accent thick: x
angle A B C
angle D E F`,
  },
  // Maths, set in the hand
  root: {
    alt: "A right triangle with legs of 1 and one half, and a hypotenuse of root 5 over 2.",
    sketch: `A = (0, 0); B = (4, 0); C = (4, 2)
polygon A B C
angle A B C
angle B A C: $\\theta$
line A B: 1
line B C: $\\frac{1}{2}$
line A C thick accent: $\\frac{\\sqrt{5}}{2}$`,
  },
  area: {
    alt: "The area under x squared from 0 to 2, shaded.",
    sketch: `axes 0 3 0 9: $x$, $f(x)$
curve x^2 from 0 to 2 fill accent
curve x^2: $f(x) = x^2$
text (2.7, 1.6): $$\\int_0^2 x^2\\,dx$$`,
  },
  turning: {
    alt: "The matrix that turns a point by theta, and the point before and after.",
    sketch: `O = (0, 0); P = (4, 0.8); Q = (2.4, 3.3)
arrow O P thick: $\\vec{v}$
arrow O Q thick accent: $R\\vec{v}$
angle P O Q: $\\theta$
text (6.4, 2.2): $$R = \\begin{pmatrix} \\cos\\theta & -\\sin\\theta \\\\ \\sin\\theta & \\cos\\theta \\end{pmatrix}$$`,
  },
  sum: {
    alt: "Vectors a and b from one point, and their sum.",
    sketch: `O = (0, 0); A = (4, 1); B = (1.5, 3)
arrow O A thick: $\\vec{a}$
arrow O B thick: $\\vec{b}$
arrow O A+B thick accent: $\\vec{a} + \\vec{b}$
line A A+B dashed muted
line B A+B dashed muted`,
  },
  quadratic: {
    alt: "From a quadratic equation to its solutions, through completing the square.",
    sketch: `box start (0, 0): $ax^2 + bx + c = 0$
box end (0, -3) accent: $$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$
arrow start end: complete the square, $a \\ne 0$`,
  },
  halves: {
    alt: "The number line with one half, root 2 and pi marked.",
    sketch: `numberline 0 4 step 1
dot (0.5, 0) accent: $\\frac{1}{2}$
dot (sqrt(2), 0) accent: $\\sqrt{2}$
dot (pi, 0) accent: $\\pi$`,
  },
};

export const mermaids = {
  steps: {
    alt: "How to guess a number: go lower if it was too big and higher if it was too small.",
    mermaid: `flowchart LR
  A[Take a guess] --> B{Too big?}
  B -->|yes| C[Go lower]
  B -->|no| D{Too small?}
  D -->|yes| E[Go higher]
  D -->|no| F([Found it])
  C --> A
  E --> A`,
  },
  leaf: {
    alt: "In a leaf, the light reactions feed the Calvin cycle, which makes glucose.",
    mermaid: `flowchart TD
  subgraph Leaf
    L[Light reactions] -->|ATP, NADPH| K[Calvin cycle]
    K -.->|ADP, NADP+| L
  end
  S((Sun)) ==> L
  W[Water] --> L
  C[CO₂] --> K
  K --> G[Glucose]
  style G fill:#fc9`,
  },
  lanes: {
    alt: "An order going from the customer to the shop and the warehouse and back.",
    mermaid: `swimlane LR
  subgraph Customer
    A[Places order]
    D[Gets parcel]
  end
  subgraph Shop
    B{In stock?}
    X[Cancels]
  end
  subgraph Warehouse
    C[Packs it]
  end
  A --> B
  B -->|yes| C
  B -->|no| X
  C --> D`,
  },
  messages: {
    alt: "A browser asks a server for a page, and the server asks a database.",
    mermaid: `sequenceDiagram
  participant B as Browser
  participant S as Server
  participant D as Database
  B->>S: GET /page
  S->>+D: query
  D-->>-S: rows
  Note over S: builds the page
  alt found
    S-->>B: 200 OK
  else missing
    S-->>B: 404
  end`,
  },
  states: {
    alt: "Solid, liquid and gas, and the changes between them.",
    mermaid: `stateDiagram-v2
  [*] --> Solid
  Solid --> Liquid: melts
  Liquid --> Solid: freezes
  Liquid --> Gas: evaporates
  Gas --> Liquid: condenses
  state Gas {
    [*] --> Steam
  }
  Gas --> [*]`,
  },
  classes: {
    alt: "Dogs and fish are animals; a dog has legs.",
    mermaid: `classDiagram
  Animal <|-- Dog
  Animal <|-- Fish
  Dog *-- Leg
  Animal : +int age
  Animal : +eat()
  class Dog{
    +bark()
  }`,
  },
  tables: {
    alt: "A customer places orders, which contain items.",
    mermaid: `erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ ITEM : contains
  ORDER {
    int id PK
    string name
  }`,
  },
  ideas: {
    alt: "Cells: animal, plant and bacteria, and what each has.",
    mermaid: `mindmap
  root((Cells))
    Animal
      Nucleus
      Mitochondria
    Plant
      Cell wall
      Chloroplasts
    Bacteria
      No nucleus`,
  },
  years: {
    alt: "Relativity from 1905 to 1919.",
    mermaid: `timeline
  title Relativity
  1905 : Special relativity
  1915 : General relativity
  1919 : Eclipse : Light bends`,
  },
  shapes: {
    alt: "The shapes a step can have.",
    mermaid: `flowchart TD
  A[/Input/] --> B[(Database)]
  B --> C[[Subroutine]]
  C --> D{{Hexagon}}
  A --> E>Flag]
  E --> D
  D x--x F((Round))`,
  },
  derive: {
    alt: "To differentiate: a power uses the power rule, a product the product rule.",
    mermaid: `flowchart TD
  A["Differentiate $f(x)$"] --> B{"Which form?"}
  B -->|"$x^n$"| C["$f'(x) = nx^{n-1}$"]
  B -->|"$u \\cdot v$"| D["$f' = u'v + uv'$"]
  C --> E["Slope at $x = a$ is $\\frac{dy}{dx}$"]
  D --> E`,
  },
};
