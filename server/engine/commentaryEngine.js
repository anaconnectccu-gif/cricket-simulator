/**
 * Context-aware Live Broadcast Commentary Generator (Section 8)
 * Generates authentic, vivid TV-style commentary captions tailored to:
 * - Batter, Bowler, Intent, Delivery Type, Venue, Phase, Milestones, Hat-trick balls, Free Hits & Luck events.
 */

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function generateBallCommentary({
  batter,
  bowler,
  fielder,
  outcome,
  runs,
  isWicket,
  dismissalType,
  extraType,
  isFreeHit,
  intent,
  deliveryType,
  venue,
  inningsNum,
  target,
  teamScore,
  wickets,
  ballsRemaining,
  batterRunsAfter,
  batterBallsAfter,
  milestoneReached,
  isHatTrickBall,
  luckEvent
}) {
  const bName = batter.fullName;
  const bwName = bowler.fullName;
  const fName = fielder ? fielder.fullName : 'the fielder';
  const delLabel = deliveryType.toLowerCase();

  if (extraType === 'WD') {
    return `${bwName} tries to angle a ${delLabel} outside off, strays too wide! Wide signalled, 1 extra added.`;
  }
  if (extraType === 'NB') {
    return `NO BALL! ${bwName} oversteps the front crease! ${runs > 1 ? `${bName} still swings for ${runs - 1} run${runs - 1 > 1 ? 's' : ''}, and` : ''} FREE HIT coming up next!`;
  }

  if (isWicket) {
    if (dismissalType === 'Bowled') {
      if (luckEvent === 'inside_edge') {
        return `CRUEL LUCK! ${bName} gets a thick inside edge off a ${delLabel} and the ball cannons straight into the timber! Stumps shattered!`;
      }
      return pick([
        `CLEAN BOWLED! ${bwName} fires a searing ${delLabel} right through the gate! Off-stump cartwheels out of the ground!`,
        `TIMBER! ${bName} (${batterRunsAfter}) plays all around a pinpoint ${delLabel} from ${bwName} and hears the death rattle!`
      ]);
    }
    if (dismissalType === 'Caught') {
      return pick([
        `IN THE AIR... AND TAKEN! ${bName} went ${intent.toLowerCase()} against the ${delLabel}, mistimes it, and ${fName} holds a sharp catch!`,
        `GONE! ${bwName} outfoxes ${bName} with a clever ${delLabel}! Edged and safely pouched by ${fName}!`
      ]);
    }
    if (dismissalType === 'LBW') {
      return `TRAPPED IN FRONT! ${bwName} hits the pads with a skiddy ${delLabel}. Umpire raises the finger — ${bName} departs plumb LBW!`;
    }
    if (dismissalType === 'Stumped') {
      return `LIGHTNING GLOVEWORK! ${bName} dances down to the ${delLabel}, misses completely, and the keeper whips off the bails in a flash!`;
    }
    if (dismissalType === 'Run Out') {
      return `DIRECT HIT! Miscommunication between the wickets! ${fName} swoops in and shatters the stumps — ${bName} is short of the crease!`;
    }
    if (dismissalType === 'Hit Wicket') {
      return `UNBELIEVABLE! ${bName} goes deep in the crease to pull the ${delLabel} and clips his own stumps! Hit wicket!`;
    }
  }

  let prefix = '';
  if (isFreeHit) prefix = '[FREE HIT] ';
  if (isHatTrickBall) prefix += '[HAT-TRICK BALL] ';

  let core = '';
  if (extraType === 'B' || extraType === 'LB') {
    core = `${bwName} beats the bat with a sharp ${delLabel}, deflects off the body for ${runs} ${extraType === 'B' ? 'bye' : 'leg-bye'}${runs > 1 ? 's' : ''}.`;
  } else if (runs === 6) {
    core = pick([
      `MAXIMUM! ${bName} clears the front leg and launches ${bwName}'s ${delLabel} high into the stands at ${venue.split(',')[0]}!`,
      `HUGE SIX! ${bName} picks the ${delLabel} early and deposits it 92 meters over cow corner!`,
      `INTO THE SECOND TIER! Pure timing from ${bName} — ${bwName} watches it sail into the night sky!`
    ]);
  } else if (runs === 4) {
    if (luckEvent === 'lucky_edge') {
      core = `EDGED AND FOUR! Thick outside edge off ${bwName}'s ${delLabel} races past slip to the third-man rope!`;
    } else {
      core = pick([
        `CRACKING FOUR! ${bName} leans into the ${delLabel} and threads the gap through cover like a laser!`,
        `FOUR RUNS! Punched off the back foot by ${bName}, racing across the lightning outfield!`,
        `BOUNDARY! ${bName} punishes ${bwName}'s ${delLabel} — bisects deep mid-wicket and long-on!`
      ]);
    }
  } else if (runs === 3) {
    core = `Great placement by ${bName} off the ${delLabel}! They push hard between the wickets and come back for three.`;
  } else if (runs === 2) {
    core = `Tucked neatly into the gap by ${bName} against the ${delLabel}; comfortable two runs.`;
  } else if (runs === 1) {
    core = pick([
      `Works the ${delLabel} into the leg side for a quick single. Strike rotates.`,
      `Dabbed to third man for one — smart rotation from ${bName}.`
    ]);
  } else {
    core = pick([
      `DOT BALL! Tight ${delLabel} from ${bwName}, ${bName} can only defend it back down the pitch.`,
      `BEATEN! ${bwName} gets the ${delLabel} to zip past ${bName}'s outside edge!`,
      `Solid block from ${bName}. ${bwName} builds pressure with a disciplined ${delLabel}.`
    ]);
  }

  let suffix = '';
  if (milestoneReached === 100) {
    suffix = ` CENTURY FOR ${bName.toUpperCase()}! Raised his bat to thunderous applause (${batterRunsAfter}* off ${batterBallsAfter})!`;
  } else if (milestoneReached === 50) {
    suffix = ` FIFTY UP FOR ${bName.toUpperCase()}! Sensational knock (${batterRunsAfter}* off ${batterBallsAfter})!`;
  } else if (inningsNum === 2 && target && ballsRemaining <= 6 && target - teamScore > 0 && target - teamScore <= 18) {
    suffix = ` Need ${target - teamScore} off ${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'} — nail-biting finish!`;
  }

  return `${prefix}${core}${suffix}`.trim();
}
