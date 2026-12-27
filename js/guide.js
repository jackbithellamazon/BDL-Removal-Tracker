// THE GUIDE: enough for somebody who has never seen the app to keep it going.
const GUIDE = [
  ['Every day, Sarah', ['Open Overview and work down Do these today. Nothing else is needed.', 'Add new removals: press Add. They come from Amazon by themselves.', 'Approve payments: check the money against the claim, then approve. One at a time.', 'If something is unclear, move it to Needs Jack and say what the question is.']],
  ['When a box arrives, Jack', ['Go to Active and scan the courier label, the removal slip or an item\u2019s LPN label.', 'Say what turned up for each product, then press Check in.', 'Anything to claim for gets a code like GG12. Put the code first in the #removals post, with the photos.', 'The bot reads the post within the hour and the claim moves on by itself.']],
  ['Making a claim', ['Ask Amazon to agree the cost first (the MSC). Allow 5 days for the answer.', 'When it is agreed, press Write case, read it once, copy it into Amazon and attach the photos.', 'Paste the case ID back into the app straight away. Payments are matched by it.', 'No money after 10 days: Chase Amazon writes the message.', 'Still nothing: escalate it. Jack emails the MD.']],
  ['A parcel that does not turn up', ['Active, Parcels lists everything 10 days late. Press Track.', 'Delivered: put the date in, then look for the box.', 'Lost: open its check-in and mark it Missing. Amazon allows 74 days from the day it shipped.']],
  ['Never', ['Never claim for a box nobody has checked in, unless the courier has lost it.', 'Never delete a post in #removals. The photos are our proof.', 'Never close a claim as paid without a reimbursement ID.']],
  ['If something breaks', ['A red bar at the top: wait a minute, then refresh.', '\u201cNot saved\u201d: leave the page open. It tries again by itself.', 'Photos not appearing: check the code is in the post, then wait an hour.', 'Anything else: send Jack a screenshot and carry on with the next job.']],
];
function openGuide() {
  appDialog('', { tone: 'ask', title: 'How Removals works', ok: 'Close' });
  const m = document.querySelector('.dlg-msg'); if (!m) return;
  m.classList.add('gd'); m.innerHTML = GUIDE.map(([t, l], i) => `<details ${i === (whoAmI() === 'jack' ? 1 : 0) ? 'open' : ''}><summary>${t}</summary><ul>${l.map(x => `<li>${x}</li>`).join('')}</ul></details>`).join('');
}
