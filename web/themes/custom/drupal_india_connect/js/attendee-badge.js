/**
 * @file
 * Draws the "I'm attending" badge on a user's own profile page, and
 * downloads or shares it as a 1080x1350 (4:5) PNG.
 *
 * The visible canvas is the image: what is previewed is what is saved, and
 * nothing is generated or stored on the server. The layout below follows
 * the design attached to issue #248. Colours come from the theme's tokens,
 * the photo, logo and icons are same-origin files (a cross-origin image
 * would make the canvas unreadable and the download fail).
 */
((Drupal, once) => {
  const WIDTH = 1080;
  const HEIGHT = 1350;
  const CENTER = { x: 520, y: 617 };
  const PHOTO_RADIUS = 380;
  const RIBBON = { radius: 418, width: 132, from: 228, to: 70 };
  const CARD = { x: 610, y: 1082, width: 410, height: 208, radius: 24 };
  const FONT = 'general-sans, sans-serif';

  const radians = (degrees) => (degrees * Math.PI) / 180;
  const font = (size, weight = 700) => `${weight} ${size}px ${FONT}`;

  const createCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    return canvas;
  };

  const loadImage = (src) =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Could not load ${src}`));
      image.src = src;
    });

  // Icon files as paths rather than images: they take their colour from the
  // page and have no intrinsic size, which not every browser can draw.
  const loadIcon = async (src) => {
    const response = await fetch(src);
    if (!response.ok) {
      throw new Error(`Could not load ${src}`);
    }
    const svg = new DOMParser().parseFromString(
      await response.text(),
      'image/svg+xml',
    ).documentElement;
    const path = new Path2D();
    svg.querySelectorAll('path').forEach((element) => {
      path.addPath(new Path2D(element.getAttribute('d')));
    });
    return { path, height: Number(svg.getAttribute('viewBox').split(/\s+/)[3]) };
  };

  // Canvas can't read var(), so let the browser resolve each token.
  const readColors = (element) => {
    const tokens = {
      navy: '--neutral-dark',
      blue: '--color--primary-50',
      lightBlue: '--color--primary-80',
      orange: '--color--secondary-50',
      paleOrange: '--color--secondary-80',
      pale: '--color--sky-94',
      white: '--color--white',
    };
    const probe = document.createElement('span');
    element.append(probe);
    const colors = {};
    Object.entries(tokens).forEach(([name, token]) => {
      probe.style.color = `var(${token})`;
      colors[name] = window.getComputedStyle(probe).color;
    });
    probe.remove();
    return colors;
  };

  // The largest font size up to `size` at which the text fits `maxWidth`.
  const fitFont = (ctx, text, size, maxWidth, weight) => {
    ctx.font = font(size, weight);
    const width = ctx.measureText(text).width;
    const fitted = width > maxWidth ? (size * maxWidth) / width : size;
    ctx.font = font(fitted, weight);
    return fitted;
  };

  const circle = (ctx, x, y, radius) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  };

  const drawIcon = (ctx, icon, color, x, y, height) => {
    const scale = height / icon.height;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = color;
    ctx.fill(icon.path);
    ctx.restore();
  };

  const drawBackground = (ctx, colors, images) => {
    ctx.fillStyle = colors.white;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Orange glow, bottom left: paint it, then fade it out to white.
    const glow = createCanvas();
    const glowCtx = glow.getContext('2d');
    const fade = glowCtx.createRadialGradient(120, 1250, 0, 120, 1250, 460);
    fade.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    glowCtx.fillStyle = fade;
    glowCtx.fillRect(0, 0, WIDTH, HEIGHT);
    glowCtx.globalCompositeOperation = 'source-in';
    glowCtx.fillStyle = colors.paleOrange;
    glowCtx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(glow, 0, 0);

    // Drupal drops, staggered, in the lower left.
    ctx.globalAlpha = 0.09;
    for (let row = 0; row < 6; row += 1) {
      for (let column = 0; column < 7; column += 1) {
        const x = 30 + column * 86 + (row % 2) * 43;
        drawIcon(ctx, images.drop, colors.navy, x, 890 + row * 76, 26);
      }
    }
    ctx.globalAlpha = 1;

    // Connected people, upper right: the dots-and-lines motif.
    const nodes = [
      [690, 60], [800, 25], [905, 80], [1010, 40], [1050, 150], [945, 175],
      [840, 150], [745, 165], [1000, 270], [900, 285], [1055, 385], [985, 470],
    ];
    const links = [
      [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 2], [5, 6], [6, 1], [6, 7],
      [7, 0], [5, 8], [8, 4], [8, 9], [9, 6], [8, 10], [10, 11], [11, 9],
    ];
    ctx.strokeStyle = colors.lightBlue;
    ctx.fillStyle = colors.lightBlue;
    ctx.lineWidth = 2;
    links.forEach(([from, to]) => {
      ctx.beginPath();
      ctx.moveTo(...nodes[from]);
      ctx.lineTo(...nodes[to]);
      ctx.stroke();
    });
    nodes.forEach(([x, y]) => {
      circle(ctx, x, y, 6);
      ctx.fill();
    });

    // Dotted orbit around the photo, a dot in each brand colour at its ends.
    const orbit = 474;
    const onOrbit = (degrees) => [
      CENTER.x + orbit * Math.cos(radians(degrees)),
      CENTER.y + orbit * Math.sin(radians(degrees)),
    ];
    ctx.fillStyle = colors.blue;
    for (let angle = 242; angle < 374; angle += 2) {
      circle(ctx, ...onOrbit(angle), 3);
      ctx.fill();
    }
    circle(ctx, ...onOrbit(240), 9);
    ctx.fill();
    ctx.fillStyle = colors.orange;
    circle(ctx, ...onOrbit(375), 11);
    ctx.fill();
  };

  const drawPhoto = (ctx, colors, images) => {
    const { x, y } = CENTER;
    ctx.save();
    circle(ctx, x, y, PHOTO_RADIUS);
    ctx.fillStyle = colors.pale;
    ctx.fill();
    ctx.clip();
    if (images.photo) {
      // Cover the circle whatever the file's proportions are.
      const { naturalWidth: width, naturalHeight: height } = images.photo;
      const scale = (PHOTO_RADIUS * 2) / Math.min(width, height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        images.photo,
        x - (width * scale) / 2,
        y - (height * scale) / 2,
        width * scale,
        height * scale,
      );
    } else {
      drawIcon(ctx, images.avatar, colors.blue, x - 230, y - 250, 460);
    }
    ctx.restore();
    circle(ctx, x, y, PHOTO_RADIUS + 3);
    ctx.lineWidth = 7;
    ctx.strokeStyle = colors.orange;
    ctx.stroke();
  };

  // Two-tone text along the bottom-left of the circle, letter by letter.
  const drawArcText = (ctx, label, colors) => {
    // Letters fan in at the top of a curve, so the word gap needs two spaces.
    const text = `${label.lead}  ${label.main}`.toUpperCase();
    const size = fitFont(ctx, text, 80, radians(96) * RIBBON.radius);
    // Capitals are about 0.7em tall: centre them across the ribbon.
    const baseline = RIBBON.radius + size * 0.35;
    const start = 128 + ((ctx.measureText(text).width / baseline) * 90) / Math.PI;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    [...text].forEach((letter, index, letters) => {
      // Measuring from the start of the text keeps the font's kerning.
      const end = ctx.measureText(letters.slice(0, index + 1).join('')).width;
      const middle = end - ctx.measureText(letter).width / 2;
      const angle = radians(start) - middle / baseline;
      ctx.save();
      ctx.translate(
        CENTER.x + baseline * Math.cos(angle),
        CENTER.y + baseline * Math.sin(angle),
      );
      ctx.rotate(angle - Math.PI / 2);
      ctx.fillStyle = index < label.lead.length ? colors.white : colors.orange;
      ctx.fillText(letter, 0, 0);
      ctx.restore();
    });
  };

  const drawRibbon = (ctx, colors, label) => {
    const ribbon = createCanvas();
    const ribbonCtx = ribbon.getContext('2d');
    ribbonCtx.lineCap = 'round';
    [
      [RIBBON.width + 8, colors.blue],
      [RIBBON.width, colors.navy],
    ].forEach(([lineWidth, color]) => {
      ribbonCtx.beginPath();
      ribbonCtx.arc(
        CENTER.x,
        CENTER.y,
        RIBBON.radius,
        radians(RIBBON.from),
        radians(RIBBON.to),
        true,
      );
      ribbonCtx.lineWidth = lineWidth;
      ribbonCtx.strokeStyle = color;
      ribbonCtx.stroke();
    });
    // Fade the top end out.
    const fade = ribbonCtx.createLinearGradient(0, 260, 0, 570);
    fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    fade.addColorStop(1, 'rgba(0, 0, 0, 1)');
    ribbonCtx.globalCompositeOperation = 'destination-in';
    ribbonCtx.fillStyle = fade;
    ribbonCtx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(ribbon, 0, 0);
    drawArcText(ctx, label, colors);
  };

  // Role labels: pills stacked up from the bottom left, beside the card.
  const drawPills = (ctx, colors, labels) => {
    const height = 74;
    const styles = [
      { fill: colors.orange, text: colors.navy },
      { fill: colors.blue, text: colors.white },
    ];
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    labels.forEach((label, index) => {
      const style = styles[index % styles.length];
      const text = `${label.lead} ${label.main}`.toUpperCase();
      const y =
        CARD.y + CARD.height - height - (labels.length - 1 - index) * (height + 14);
      const size = fitFont(ctx, text, 42, 440);
      ctx.beginPath();
      ctx.roundRect(60, y, ctx.measureText(text).width + 64, height, height / 2);
      ctx.fillStyle = style.fill;
      ctx.fill();
      ctx.fillStyle = style.text;
      ctx.fillText(text, 92, y + height / 2 + size * 0.35);
    });
  };

  const drawEventCard = (ctx, colors, images, data) => {
    const middle = CARD.x + CARD.width / 2;

    ctx.beginPath();
    ctx.roundRect(CARD.x, CARD.y, CARD.width, CARD.height, CARD.radius);
    ctx.fillStyle = colors.white;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = colors.navy;
    ctx.stroke();

    const logoWidth = 218;
    const logoHeight =
      (logoWidth * images.logo.naturalHeight) / images.logo.naturalWidth;
    ctx.drawImage(
      images.logo,
      middle - logoWidth / 2,
      CARD.y + 14,
      logoWidth,
      logoHeight,
    );

    ctx.fillStyle = colors.navy;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    fitFont(ctx, data.dates, 25, CARD.width - 48);
    ctx.fillText(data.dates, middle, CARD.y + 159);
    fitFont(ctx, data.venue, 22, CARD.width - 48, 600);
    ctx.fillText(data.venue, middle, CARD.y + 188);

    // Ticket hexagon, overlapping the card's top right corner.
    const hexagon = { x: 940, y: 1004, radius: 84 };
    ctx.beginPath();
    for (let corner = 0; corner < 6; corner += 1) {
      const angle = radians(corner * 60 - 90);
      ctx.lineTo(
        hexagon.x + hexagon.radius * Math.cos(angle),
        hexagon.y + hexagon.radius * Math.sin(angle),
      );
    }
    ctx.closePath();
    ctx.fillStyle = colors.blue;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.stroke();
    drawIcon(ctx, images.ticket, colors.white, hexagon.x - 38, hexagon.y - 38, 76);
  };

  const drawBadge = async (section, canvas, data) => {
    const [logo, drop, avatar, ticket, photo] = await Promise.all([
      loadImage(data.assets.logo),
      loadIcon(data.assets.drop),
      loadIcon(data.assets.avatar),
      loadIcon(data.assets.ticket),
      // A picture that fails to load falls back to the default avatar.
      data.photo ? loadImage(data.photo).catch(() => null) : null,
      document.fonts.load(font(80)),
      document.fonts.load(font(22, 600)),
    ]);
    const images = { logo, drop, avatar, ticket, photo };
    const colors = readColors(section);
    const [attending, ...roles] = data.labels;
    const ctx = canvas.getContext('2d');

    drawBackground(ctx, colors, images);
    drawPhoto(ctx, colors, images);
    drawRibbon(ctx, colors, attending);
    drawPills(ctx, colors, roles);
    drawEventCard(ctx, colors, images, data);

    const blob = await new Promise((resolve) => {
      canvas.toBlob(resolve, 'image/png');
    });
    if (!blob) {
      throw new Error('The browser returned no image.');
    }
    return {
      file: new File([blob], data.filename, { type: 'image/png' }),
      photoFailed: Boolean(data.photo && !photo),
    };
  };

  const download = (file) => {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    // Safari reads the URL after the click returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  Drupal.behaviors.dacAttendeeBadge = {
    attach(context) {
      once('dac-badge', '.dac-badge', context).forEach(async (section) => {
        const canvas = section.querySelector('canvas');
        const caption = section.querySelector('.dac-badge__caption');
        const status = section.querySelector('.dac-badge__status');
        const shareItem = section.querySelector('[data-badge-share]');
        const downloadButton = section.querySelector('[data-badge-download] button');

        section.querySelector('[data-badge-copy] button').addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(caption.value);
            status.textContent = Drupal.t('Copied.');
          } catch (e) {
            // No clipboard access: select the text so it can be copied.
            caption.select();
            status.textContent = Drupal.t('Press Ctrl+C or Cmd+C to copy.');
          }
        });

        downloadButton.disabled = true;
        section.hidden = false;

        let badge;
        try {
          badge = await drawBadge(section, canvas, JSON.parse(section.dataset.badge));
        } catch (e) {
          canvas.hidden = true;
          status.textContent = Drupal.t('Your badge could not be created. Reload the page to try again.');
          return;
        }

        if (badge.photoFailed) {
          status.textContent = Drupal.t('Your profile picture could not be loaded, so the badge shows a default one.');
        }
        downloadButton.disabled = false;
        downloadButton.addEventListener('click', () => {
          download(badge.file);
          status.textContent = Drupal.t('Badge downloaded.');
        });

        // Phones mostly: hand the image and the text to another app.
        const shareData = { files: [badge.file], text: caption.value };
        if (navigator.canShare && navigator.canShare(shareData)) {
          shareItem.hidden = false;
          shareItem.querySelector('button').addEventListener('click', async () => {
            try {
              await navigator.share(shareData);
            } catch (e) {
              if (e.name !== 'AbortError') {
                status.textContent = Drupal.t('Sharing did not work. Download the badge instead.');
              }
            }
          });
        }
      });
    },
  };
})(Drupal, once);
