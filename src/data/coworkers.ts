import type { CoworkerProfile } from '../types/world';

export const COWORKERS: readonly CoworkerProfile[] = [
  {
    id: 'mara',
    name: 'Mara',
    role: 'HR',
    stationId: 'desk_mara',
    tile: { x: 4, y: 8 },
    x: 64,
    y: 124,
    sortY: 141,
    spriteKey: 'npc_mara',
    portraitKey: 'portrait_mara',
    banter: {
      greeting: 'Oh, hi! Everything on my desk is behaving so far today. Want a quick HR update?',
      replies: [
        {
          label: "How's the PC holding up?",
          response: 'Smooth as butter right now! I even closed half of my browser tabs this morning.',
        },
        {
          label: 'Just checking in!',
          response: 'Always appreciate it! Remember to stretch and grab water between tickets.',
        },
      ],
    },
  },
  {
    id: 'ken',
    name: 'Ken',
    role: 'Accounting',
    stationId: 'desk_ken',
    tile: { x: 10, y: 8 },
    x: 168,
    y: 124,
    sortY: 141,
    spriteKey: 'npc_ken',
    portraitKey: 'portrait_ken',
    banter: {
      greeting: 'Morning! Spreadsheets are aligned and my coffee is still warm. Rare miracle.',
      replies: [
        {
          label: 'Any weird popups today?',
          response: 'Not yet, knock on wood! I promise I am not clicking any mystery attachments.',
        },
        {
          label: "Carry on, I'll stay nearby.",
          response: 'Thanks! Knowing you are over in the IT corner makes month-end way less scary.',
        },
      ],
    },
  },
  {
    id: 'priya',
    name: 'Priya',
    role: 'UX Design',
    stationId: 'desk_priya',
    tile: { x: 18, y: 8 },
    x: 296,
    y: 124,
    sortY: 141,
    spriteKey: 'npc_priya',
    portraitKey: 'portrait_priya',
    banter: {
      greeting: 'Hey! I love the new break room floor tiles—gives the whole office way better flow!',
      replies: [
        {
          label: 'Working on anything fun?',
          response: 'Polishing our cozy dashboard icons. Pixel perfection takes patience!',
        },
        {
          label: 'Tried the arcade yet?',
          response: 'Once during lunch—Sam almost beat my Packet Snake score, so I have to defend my crown.',
        },
      ],
    },
  },
  {
    id: 'devon',
    name: 'Devon',
    role: 'Sales Lead',
    stationId: 'desk_devon',
    tile: { x: 25, y: 8 },
    x: 400,
    y: 124,
    sortY: 141,
    spriteKey: 'npc_devon',
    portraitKey: 'portrait_devon',
    banter: {
      greeting: 'Big morning! Two client demos lined up and my headset is actually charged.',
      replies: [
        {
          label: 'Need Wi-Fi checked?',
          response: 'Signal looks solid so far! Having you on speed-dial is my secret weapon.',
        },
        {
          label: 'Good luck on the calls!',
          response: 'Appreciate it! Might swing by the snack bar after I close this deal.',
        },
      ],
    },
  },
  {
    id: 'toby',
    name: 'Toby',
    role: 'Intern',
    stationId: 'desk_toby',
    tile: { x: 4, y: 13 },
    x: 64,
    y: 204,
    sortY: 221,
    spriteKey: 'npc_toby',
    portraitKey: 'portrait_toby',
    banter: {
      greeting: 'Yo! I did NOT unplug anything today. That has to be a new personal record!',
      replies: [
        {
          label: 'Proud of you, Toby.',
          response: 'Haha thanks! I only restarted my PC once because the mouse looked sleepy.',
        },
        {
          label: 'Leave the router alone, okay?',
          response: 'Cross my heart! Those blinking green lights are way too tempting though.',
        },
      ],
    },
  },
  {
    id: 'lin',
    name: 'Lin',
    role: 'Data Analyst',
    stationId: 'desk_lin',
    tile: { x: 10, y: 13 },
    x: 168,
    y: 204,
    sortY: 221,
    spriteKey: 'npc_lin',
    portraitKey: 'portrait_lin',
    banter: {
      greeting: 'Hi! Running a quiet query batch right now—no overheating fans yet.',
      replies: [
        {
          label: 'How are the charts looking?',
          response: 'Super clean! Turns out ticket mood climbs whenever the break room has fresh donuts.',
        },
        {
          label: 'Ping me if it lags.',
          response: 'Will do! Thanks for keeping the floor humming smoothly.',
        },
      ],
    },
  },
  {
    id: 'sam',
    name: 'Sam',
    role: 'Marketing',
    stationId: 'desk_sam',
    tile: { x: 18, y: 13 },
    x: 296,
    y: 204,
    sortY: 221,
    spriteKey: 'npc_sam',
    portraitKey: 'portrait_sam',
    banter: {
      greeting: 'Hey IT superstar! Brainstorming slogans and definitely eyeing those glazed donuts.',
      replies: [
        {
          label: 'Favorite donut flavor?',
          response: 'Pink sprinkle, zero debate. Instant +10 creativity!',
        },
        {
          label: 'Need help with the printer?',
          response: 'Not yet—I learned my lesson after printing 40 flyers in grayscale last week.',
        },
      ],
    },
  },
  {
    id: 'reyes',
    name: 'Ms. Reyes',
    role: 'Manager',
    stationId: 'desk_reyes',
    tile: { x: 25, y: 13 },
    x: 400,
    y: 204,
    sortY: 221,
    spriteKey: 'npc_reyes',
    portraitKey: 'portrait_reyes',
    banter: {
      greeting: 'Good morning! Quiet floors are my favorite floors—thanks for keeping things humming.',
      replies: [
        {
          label: 'Ready for the board calls!',
          response: 'Excellent. I will ping the Helpdesk right away if anything urgent pops up.',
        },
        {
          label: 'Just doing a quick round.',
          response: 'Very proactive. Do not forget to take a breather before five o’clock.',
        },
      ],
    },
  },
];
