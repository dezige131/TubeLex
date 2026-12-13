import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';

const remToPxPlugin = {
  postcssPlugin: 'tubelex-rem-to-px',
  Declaration(decl) {
    if (decl.value && decl.value.includes('rem')) {
      decl.value = decl.value.replace(/(-?\d*\.?\d+)rem\b/g, (_, num) => {
        const px = parseFloat(num) * 16;
        return `${Number(px.toFixed(3))}px`;
      });
    }
  },
};

export default {
  plugins: [tailwindcss(), autoprefixer(), remToPxPlugin],
};
