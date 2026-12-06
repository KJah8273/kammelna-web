using UnityEngine;

namespace Kammelna
{
    /// <summary>
    /// Small local audio layer.  All clips are recovered from the supplied XAPK.
    /// WebGL requires a user gesture before audio starts, so the music is armed on
    /// the first button/card press rather than autoplaying.
    /// </summary>
    public sealed class SoundManager : MonoBehaviour
    {
        private const string SoundKey = "kammelna.sound.v1";

        private AudioSource _music;
        private AudioSource _sfx;
        private AudioClip[] _cards;
        private AudioClip _click;
        private AudioClip _turn;
        private AudioClip _winRound;
        private AudioClip _loseRound;
        private AudioClip _winGame;
        private AudioClip _loseGame;
        private AudioClip _kaboot;
        private AudioClip _playNow;
        private bool _musicArmed;

        public bool Enabled { get; private set; }

        public void Init()
        {
            Enabled = PlayerPrefs.GetInt(SoundKey, 1) != 0;

            AudioSource[] sources = gameObject.GetComponents<AudioSource>();
            if (sources.Length < 2)
            {
                _music = gameObject.AddComponent<AudioSource>();
                _sfx = gameObject.AddComponent<AudioSource>();
            }
            else
            {
                _music = sources[0];
                _sfx = sources[1];
            }

            _music.playOnAwake = false;
            _music.loop = true;
            _music.volume = 0.20f;
            _sfx.playOnAwake = false;
            _sfx.loop = false;
            _sfx.volume = 0.75f;

            _click = Load("Audio/click");
            _turn = Load("Audio/your-turn");
            _winRound = Load("Audio/win-round");
            _loseRound = Load("Audio/lose-round");
            _winGame = Load("Audio/win-game");
            _loseGame = Load("Audio/lose-game");
            _kaboot = Load("Audio/kaboot");
            _playNow = Load("Audio/play-now");
            _music.clip = Load("Audio/main-theme");
            _cards = new AudioClip[6];
            for (int i = 0; i < _cards.Length; i++) _cards[i] = Load("Audio/card" + (i + 1));
        }

        private static AudioClip Load(string path) => Resources.Load<AudioClip>(path);

        public void ArmMusic()
        {
            if (!Enabled || _music == null || _music.clip == null) return;
            if (!_musicArmed)
            {
                _musicArmed = true;
                _music.Play();
            }
            else if (!_music.isPlaying)
            {
                _music.Play();
            }
        }

        public void Toggle()
        {
            Enabled = !Enabled;
            PlayerPrefs.SetInt(SoundKey, Enabled ? 1 : 0);
            PlayerPrefs.Save();
            if (!Enabled)
            {
                if (_music != null) _music.Stop();
                if (_sfx != null) _sfx.Stop();
            }
            else
            {
                ArmMusic();
            }
        }

        public void PlayClick() => Play(_click, 0.55f);
        public void PlayTurn() => Play(_turn, 0.75f);
        public void PlayWinRound() => Play(_winRound, 0.85f);
        public void PlayLoseRound() => Play(_loseRound, 0.85f);
        public void PlayWinGame() => Play(_winGame, 0.9f);
        public void PlayLoseGame() => Play(_loseGame, 0.9f);
        public void PlayKaboot() => Play(_kaboot, 0.9f);
        public void PlayPlayNow() => Play(_playNow, 0.7f);

        public void PlayCard()
        {
            if (_cards == null || _cards.Length == 0) return;
            AudioClip clip = _cards[Random.Range(0, _cards.Length)];
            Play(clip, 0.6f);
        }

        private void Play(AudioClip clip, float volume)
        {
            if (!Enabled || clip == null || _sfx == null) return;
            _sfx.PlayOneShot(clip, volume);
        }
    }
}
