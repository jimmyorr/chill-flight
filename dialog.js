// --- DIALOG ---
// People talk in a box along the bottom of the screen (jobs.js opens it):
// their pixel face (faces.js), their name and their words, one line at a
// time, typed out while their mouth moves. They blink now and then. A tap,
// click or Enter shows the whole line, then the next one, then closes it.
// A question waits on its last line for Sure thing (Enter or Y) or Not
// right now (N).
import {state} from './state.js';
import {
  FACES,
  MOUTH_SECONDS,
  BLINK_SECONDS,
  BLINK_SHUT_SECONDS,
  drawFace,
  outfitOf,
} from './faces.js';
import {playDialogBlip} from './sfx-events.js';
import {NO_SPACES, t} from './i18n.js';

// Characters typed per second (Chinese says more in each one)
const TYPE_RATE = NO_SPACES ? 18 : 35;

const dialog = document.getElementById('npc-dialog');
const portrait = document.getElementById('npc-portrait');
const dialogName = document.getElementById('npc-dialog-name');
const dialogText = document.getElementById('npc-dialog-text');
const choices = document.getElementById('npc-dialog-choices');
const typedText = document.createTextNode('');
const untyped = document.createElement('span');
untyped.className = 'npc-dialog-untyped';

let face = null;
let voice = '';
let lines = [];
let lineIndex = 0;
let typing = null;
let onAnswer = null;
let mouthClosed = false;
let eyesClosed = false;
let blinking = null;
// What each person is wearing, by name (changeOutfit)
const wearing = {};

function drawPortrait() {
  drawFace(portrait, face, {mouthClosed, eyesClosed});
}

// Shuts their eyes for a moment every BLINK_SECONDS while the box is open
function blink() {
  const shut = (performance.now() / 1000) % BLINK_SECONDS < BLINK_SHUT_SECONDS;
  if (shut === eyesClosed) return;
  eyesClosed = shut;
  drawPortrait();
}

function stopTyping() {
  if (typing) clearInterval(typing);
  typing = null;
  mouthClosed = false;
  drawPortrait();
  if (onAnswer && lineIndex === lines.length - 1) {
    choices.hidden = false;
    dialog.classList.add('asking');
  }
}

// Shows the first shown letters of line. The rest is laid out unseen, so
// the box is the line's full height from the first letter (no growing a row
// at a time) and words don't hop to the next row as they type.
function setTyped(line, shown) {
  typedText.data = line.slice(0, shown);
  untyped.textContent = line.slice(shown);
}

function showLine() {
  stopTyping();
  choices.hidden = true;
  dialog.classList.remove('asking');
  // Room for the answer buttons only on a question's last line
  dialog.classList.toggle(
    'will-ask',
    Boolean(onAnswer) && lineIndex === lines.length - 1,
  );
  const line = lines[lineIndex];
  const started = performance.now();
  dialogText.replaceChildren(typedText, untyped);
  setTyped(line, 0);
  let blipped = 0;
  typing = setInterval(() => {
    const elapsed = (performance.now() - started) / 1000;
    const shown = Math.min(line.length, Math.floor(elapsed * TYPE_RATE));
    setTyped(line, shown);
    // A blip every other letter as it types (not for spaces)
    if (shown - blipped >= 2 && line[shown - 1] !== ' ') {
      blipped = shown;
      playDialogBlip(voice);
    }
    mouthClosed = Math.floor(elapsed / MOUTH_SECONDS) % 2 === 1;
    drawPortrait();
    if (shown >= line.length) stopTyping();
  }, 1000 / TYPE_RATE);
}

// name puts on their outfit named outfit, or their usual face with none
// (jobs.js calls this on landing, with the job they're talking about)
export function changeOutfit(name, outfit) {
  wearing[name] = outfitOf(FACES[name], outfit);
}

// person ({name}) says newLines. With answer, the last line is a
// question, and answer(yes) is called with the reply.
export function openDialog(person, newLines, answer = null) {
  if (!dialog || !newLines?.length) return;
  dialogName.textContent = t(person.name);
  face = wearing[person.name] || FACES[person.name];
  voice = person.name;
  lines = newLines;
  lineIndex = 0;
  onAnswer = answer;
  dialog.hidden = false;
  if (!blinking) blinking = setInterval(blink, 50);
  showLine();
}

export function isDialogOpen() {
  return Boolean(dialog && !dialog.hidden);
}

// (jobs.js calls this when you leave the airport mid-conversation)
export function closeDialog() {
  onAnswer = null;
  clearInterval(blinking);
  blinking = null;
  eyesClosed = false;
  stopTyping();
  if (dialog) dialog.hidden = true;
  lines = [];
}

function advanceDialog() {
  if (!lines.length) return;
  if (typing) {
    stopTyping();
    setTyped(lines[lineIndex], lines[lineIndex].length);
    return;
  }
  // The question waits for an answer
  if (onAnswer && lineIndex === lines.length - 1) return;
  lineIndex++;
  if (lineIndex < lines.length) showLine();
  else closeDialog();
}

function answer(yes) {
  const respond = onAnswer;
  if (!respond || !choices || choices.hidden) return;
  onAnswer = null;
  respond(yes);
}

if (dialog) {
  dialog.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const choice = e.target.closest('[data-choice]');
    if (choice) answer(choice.dataset.choice === 'yes');
    else advanceDialog();
  });
}
window.addEventListener('keydown', (e) => {
  if (state.isPaused || !lines.length) return;
  const key = e.key.toLowerCase();
  if (onAnswer && choices && !choices.hidden) {
    if (key === 'enter' || key === 'y') answer(true);
    else if (key === 'n') answer(false);
  } else if (key === 'enter') {
    advanceDialog();
  }
});
