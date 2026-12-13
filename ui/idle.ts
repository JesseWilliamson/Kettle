// Sample once at the start of a glance. Later movement never steers it.
export function idleMotion(face: number, random = Math.random) {
  let next = 5 + random() * 4,
    eligible = 10 + random() * 9,
    blinkAt = 2 + random() * 3;
  let start = -10,
    duration = 1,
    x = 0,
    y = 0,
    tilt = 0,
    nod = 0,
    smile = 0,
    second = false;
  return (
    seconds: number,
    idle: boolean,
    target: () => { x: number; y: number } | undefined,
  ) => {
    if (!idle) {
      start = -10;
      next = seconds + 5;
    }
    if (seconds >= next) {
      const mouse = seconds >= eligible ? target() : undefined;
      start = seconds;
      duration = mouse ? 1.15 : 1.65 + random() * 0.85;
      next = seconds + duration + 7 + random() * 8;
      x = y = tilt = nod = smile = 0;
      if (mouse) {
        eligible = seconds + 24 + random() * 16;
        x = 0.56 * Math.tanh(mouse.x / 260);
        y = 0.45 * Math.tanh(mouse.y / 220);
      } else {
        const direction = random() < 0.5 ? -1 : 1;
        switch ((face + Math.floor(random() * 3)) % 5) {
          case 0:
            nod = 0.13;
            smile = 0.22;
            break;
          case 1:
            x = 0.22 * direction;
            tilt = 0.09 * direction;
            break;
          case 2:
            y = -0.27;
            x = 0.19 * direction;
            break;
          case 3:
            tilt = 0.065 * direction;
            smile = 0.33;
            break;
          case 4:
            x = 0.32 * direction;
            y = 0.11;
            break;
        }
      }
    }
    if (seconds > blinkAt + 0.42) {
      blinkAt = seconds + 3.3 + random() * 4.2;
      second = (face === 0 || face === 7) && random() < 0.32;
    }
    const delta = seconds - blinkAt;
    const blink = Math.min(
      1,
      Math.abs(delta) * 10,
      second ? Math.abs(delta - 0.24) * 10 : 1,
    );
    const phase = Math.min(1, (seconds - start) / duration);
    const w = phase >= 1 ? 0 : Math.sin(phase * Math.PI) ** 2;
    return {
      x: x * w,
      y: y * w,
      tilt: tilt * w,
      nod: nod * w * Math.sin(phase * 2 * Math.PI),
      smile: smile * w,
      blink,
    };
  };
}
