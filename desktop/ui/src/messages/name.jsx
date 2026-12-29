import { nameToEmoji } from 'gemoji';

const SHORTCODE = /:([\w+-]+):/g;

// a name the way its server draws it: `emojis` holds the pictures of the
// server, a common shortcode becomes the character
export const Name = ({ person: { name, emojis = {} } }) =>
  name.split(SHORTCODE).map((part, index) => {
    if (index % 2 === 0) {
      return part;
    }

    if (emojis[part]) {
      return (
        <img
          key={index}
          src={emojis[part]}
          alt={`:${part}:`}
          title={`:${part}:`}
          draggable={false}
          className="inline-block h-[1.25em] w-auto align-[-0.25em]"
        />
      );
    }

    return nameToEmoji[part] ?? `:${part}:`;
  });
