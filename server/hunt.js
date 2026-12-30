const clue = (location, path, step, text, answer) => ({ role: 'main', location, path, step, text, answer, answerType: 'both' });
const task = (location, text) => ({ role: 'task', location, text, answerType: 'photo' });
const last = (step, text, answer) => ({ role: 'final', step, text, answer, answerType: 'text' });

const locations = ['PMC', 'Amphitheatre', 'Canteen', 'Ground in front of new girls hostel', 'Sports Ground'];

const pmc = 'pmc | p m c';
const amphi = 'amphitheatre | amphitheater | amphi | open air theatre | open air theater | oat';
const canteen = 'canteen | cafeteria | mess | food court';
const girls = 'girls hostel ground | new girls hostel | girls hostel | new girls hostel ground | ground in front of new girls hostel | gh ground';
const sports = 'sports ground | sports complex | playground | cricket ground | football ground | ground';
const gate = 'main gate | gate | entrance gate | college gate | entrance';
const aditi = 'aditi';
const boys = 'boys hostel | boys hostel gate | bh | hostel';
const assembly = 'assembly point | assembly area | fire assembly point';
const fountain = 'fountain | water fountain';
const court = 'basketball court | basketball | court | basketball pole';
const library = 'library | lib';

const clues = [
  clue(1, 1, 1, 'Every student crosses me on day one,\nGuards greet you here before classes have begun.\nFind where the campus begins.', gate),
  clue(1, 1, 2, 'Hungry between lectures? My name is what you say,\nA snack, a chai, a chat, and you are on your way.\nWhich shop am I?', aditi),
  clue(1, 1, 3, 'Three letters make my name, no more, no less,\nThis is where your path ends. Can you guess?', pmc),
  clue(1, 2, 1, 'Laundry, laughter and lights on till three,\nThe boys call me home. Who can I be?', boys),
  clue(1, 2, 2, 'When the alarm rings, nobody hides,\nA green board tells you to gather by my side.', assembly),
  clue(1, 2, 3, 'You were told to gather, now gather your wits:\nP comes first and C comes last. Which place fits?', pmc),
  clue(1, 3, 1, 'Boundaries, goals and grass under the sun,\nThis is where matches are lost and won.', sports),
  clue(1, 3, 2, 'I rise and fall but never leave,\nWater dances here from morning to eve.', fountain),
  clue(1, 3, 3, 'Leave the water, follow the way\nto the place with a three-letter name where your path ends today.', pmc),

  clue(2, 1, 1, 'Cars slow down and ID cards come out,\nThis is where the campus starts, no doubt.', gate),
  clue(2, 1, 2, 'I throw coins of light into the air,\nand catch every drop with water to spare.', fountain),
  clue(2, 1, 3, 'Empty steps wait for a crowd,\nunder the open sky, claps get loud.', amphi),
  clue(2, 2, 1, 'Thousands of voices, yet nobody speaks,\nTurn my pages for days or for weeks.', library),
  clue(2, 2, 2, 'If a siren sounds, walk, do not run,\nMeet here and count everyone.', assembly),
  clue(2, 2, 3, 'I have a stage but not a door,\nsteps for seats and sky for a roof. Where are you headed for?', amphi),

  clue(3, 1, 1, 'Silence is my only rule,\nI hold more stories than the whole school.', library),
  clue(3, 1, 2, 'Orange ball, white net, iron ring,\nHere a jump shot is everything.', court),
  clue(3, 1, 3, 'Plates clatter, queues grow long,\nfollow the smell and you cannot go wrong.', canteen),
  clue(3, 2, 1, 'Alarms ring at eight but no one wakes,\nThis is the home the boys\' side makes.', boys),
  clue(3, 2, 2, 'My jets reach up but never touch the sky,\nFind me where water leaps up high.', fountain),
  clue(3, 2, 3, 'Lunch, gossip and plates to return,\nThis is the place where the stoves burn.', canteen),

  clue(4, 1, 1, 'Autos drop you, guards let you through,\nFind the first thing the campus shows you.', gate),
  clue(4, 1, 2, 'Dribble, jump and let it fly,\nThe ring is ten feet high.', court),
  clue(4, 1, 3, 'The newest home on the girls\' side,\nwith open grass in front, flat and wide.', girls),
  clue(4, 2, 1, 'Quick bite, cold drink, a bench outside,\nMy name has five letters and begins with an A with pride.', aditi),
  clue(4, 2, 2, 'In a fire drill everyone comes to me,\nLook for the sign that is green to see.', assembly),
  clue(4, 2, 3, 'New building, new rooms, new neighbours all around,\nStop just before it, on the open ground.', girls),

  clue(5, 1, 1, 'Borrow from me and bring it back,\nor a fine will follow your track.', library),
  clue(5, 1, 2, 'I am always wet but never swim,\nI spray and splash up to the brim.', fountain),
  clue(5, 1, 3, 'Whistles, boundaries, a cheering crowd,\nThis is where sweat makes the college proud.', sports),
  clue(5, 2, 1, 'Maggi, biscuits and a break from class,\nFriends meet at my counter as the lectures pass.', aditi),
  clue(5, 2, 2, 'Slippers in the corridor, music through the wall,\nThe boys who live here know it all.', boys),
  clue(5, 2, 3, 'No walls, no roof, just lines on the ground,\nWhere the biggest matches on campus are found.', sports),
];

const tasks = [
  task(1, 'Spell the letters T and F with your bodies. The whole team must be in the photo.'),
  task(2, 'Recreate the pose of any famous movie scene on the steps. Upload a photo of the whole team in the pose.'),
  task(3, 'Buy a snack from the canteen and eat it outside Aditi. Upload a photo of the whole team eating.'),
  task(4, 'Jump together! Upload a photo with every team member in the air at the same time.'),
  task(5, 'Teamwork challenge: pass a ball 10 times around the team without dropping it. Upload a short video.'),
];

const finals = [
  last(1, 'DRAFT: replace this in Admin. First clue of the final round.', 'draft one'),
  last(2, 'DRAFT: replace this in Admin. Second clue of the final round.', 'draft two'),
  last(3, 'DRAFT: replace this in Admin. This clue must lead to the final location.', 'draft three'),
];

const drops = [
  { kind: 'hint', text: 'Stuck? Every clue is a real place on campus. Read the last line again, it says the most.', answer: '', points: 0 },
  { kind: 'hint', text: 'Take the photo as soon as you reach a place. You need it together with the name.', answer: '', points: 0 },
  { kind: 'bonus', text: 'I have cities but no houses, rivers but no water, and roads but no cars. What am I?', answer: 'map', points: 5 },
];

const stations = [
  { name: 'Decode the Code', about: 'Decode a secret coded message.' },
  { name: 'Missing Pieces', about: 'Put the missing words in the right order to reveal the answer.' },
  { name: 'Tech Trivia', about: 'Answer general knowledge and campus questions.' },
  { name: 'Crack the Lock', about: 'Solve riddles to find the number combination.' },
  { name: 'Teamwork Challenge', about: 'Finish a small physical or coordination activity together.' },
];

const mystery = `Five locations. Countless clues. Fifty teams became ten.
But what you are searching for has never been a treasure of gold.
Your next destination holds something that belongs to everyone, yet remains hidden from all.
The final mystery awaits.`;

const treasure = `You have travelled through paths unknown.
You have decoded messages, conquered challenges and outsmarted the competition.
But the final treasure was never meant to be handed to you.
Look around. The answer is hidden where the journey ends.
One logo. One box. One winner.
Find what represents the TechFiesta, and claim your victory.`;

module.exports = { locations, clues, tasks, finals, drops, stations, mystery, treasure };
