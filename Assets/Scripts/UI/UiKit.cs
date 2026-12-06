using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Kammelna
{
    /// <summary>Small runtime uGUI toolkit used by the reconstructed screens.</summary>
    public static class UiKit
    {
        public static Font BodyFont;
        public static Font DisplayFont;
        public static Action AnyButtonClicked;

        private static readonly Dictionary<int, Sprite> RoundedCache = new Dictionary<int, Sprite>();
        private static Sprite _white;
        private static Sprite _circle;
        private static Sprite _ring;
        private static Sprite _shadow;
        private static Sprite[] _suitIcons;

        public static readonly Color Ink = new Color(0.23f, 0.13f, 0.07f, 1f);
        public static readonly Color Cream = new Color(1f, 0.96f, 0.86f, 1f);
        public static readonly Color Gold = new Color(0.93f, 0.72f, 0.25f, 1f);
        public static readonly Color DeepGold = new Color(0.66f, 0.43f, 0.10f, 1f);
        public static readonly Color Brown = new Color(0.34f, 0.18f, 0.09f, 1f);
        public static readonly Color DeepBrown = new Color(0.20f, 0.10f, 0.05f, 1f);
        public static readonly Color Green = new Color(0.09f, 0.39f, 0.24f, 1f);
        public static readonly Color Red = new Color(0.62f, 0.13f, 0.12f, 1f);

        public static Canvas CreateCanvas(out RectTransform stage)
        {
            GameObject canvasGo = new GameObject("KammelnaCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            Canvas canvas = canvasGo.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.pixelPerfect = false;

            CanvasScaler scaler = canvasGo.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1080f, 1920f);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;
            scaler.matchWidthOrHeight = 1f;

            if (UnityEngine.Object.FindFirstObjectByType<EventSystem>() == null)
            {
                GameObject eventGo = new GameObject("EventSystem", typeof(EventSystem), typeof(StandaloneInputModule));
                UnityEngine.Object.DontDestroyOnLoad(eventGo);
            }

            RectTransform canvasRect = canvasGo.GetComponent<RectTransform>();
            Stretch(canvasRect);

            Image backdrop = Image(canvasRect, "Backdrop", null, new Color(0.055f, 0.035f, 0.025f, 1f));
            Stretch(backdrop.rectTransform);

            GameObject stageGo = new GameObject("Stage", typeof(RectTransform));
            stageGo.transform.SetParent(canvasRect, false);
            stage = stageGo.GetComponent<RectTransform>();
            stage.anchorMin = stage.anchorMax = new Vector2(0.5f, 0.5f);
            stage.pivot = new Vector2(0.5f, 0.5f);
            stage.sizeDelta = new Vector2(1080f, 1920f);
            stage.anchoredPosition = Vector2.zero;

            // Soft frame around the portrait stage.
            Image frame = Image(stage, "Stage Frame", Rounded(28), new Color(0.52f, 0.34f, 0.13f, 0.75f));
            Stretch(frame.rectTransform);
            frame.rectTransform.offsetMin = new Vector2(-5f, -5f);
            frame.rectTransform.offsetMax = new Vector2(5f, 5f);

            GameObject contentGo = new GameObject("Stage Content", typeof(RectTransform), typeof(RectMask2D));
            contentGo.transform.SetParent(stage, false);
            RectTransform content = contentGo.GetComponent<RectTransform>();
            Stretch(content);
            return canvas;
        }

        public static RectTransform NewRect(Transform parent, string name)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            return go.GetComponent<RectTransform>();
        }

        public static void Stretch(RectTransform rt)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;
        }

        public static void Place(RectTransform rt, Vector2 anchor, Vector2 pivot, Vector2 pos, Vector2 size)
        {
            rt.anchorMin = rt.anchorMax = anchor;
            rt.pivot = pivot;
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;
        }

        public static void PlaceBottom(RectTransform rt, Vector2 pos, Vector2 size)
        {
            Place(rt, new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), pos, size);
        }

        public static void PlaceTop(RectTransform rt, Vector2 pos, Vector2 size)
        {
            Place(rt, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), pos, size);
        }

        public static Image Image(Transform parent, string name, Sprite sprite, Color color)
        {
            RectTransform rt = NewRect(parent, name);
            Image image = rt.gameObject.AddComponent<Image>();
            image.sprite = sprite;
            image.color = color;
            image.raycastTarget = false;
            image.preserveAspect = false;
            if (sprite != null && sprite.border != Vector4.zero) image.type = UnityEngine.UI.Image.Type.Sliced;
            return image;
        }

        public static Image Panel(Transform parent, string name, Vector2 anchor, Vector2 pivot,
            Vector2 pos, Vector2 size, Color color, int radius = 22, bool shadow = true, bool border = false)
        {
            if (shadow)
            {
                Image sh = Image(parent, name + " Shadow", Rounded(radius), new Color(0f, 0f, 0f, 0.25f));
                Place(sh.rectTransform, anchor, pivot, pos + new Vector2(0f, -7f), size + new Vector2(10f, 10f));
                sh.rectTransform.SetSiblingIndex(parent.childCount - 1);
            }
            if (border)
            {
                Image bd = Image(parent, name + " Border", Rounded(radius), Gold);
                Place(bd.rectTransform, anchor, pivot, pos, size + new Vector2(7f, 7f));
            }
            Image panel = Image(parent, name, Rounded(radius), color);
            Place(panel.rectTransform, anchor, pivot, pos, size);
            panel.raycastTarget = true;
            return panel;
        }

        /// <summary>Uses the recovered sprite and its original nine-slice border.</summary>
        public static Image ArtPanel(Transform parent, string name, Sprite sprite, Vector2 anchor,
            Vector2 pivot, Vector2 pos, Vector2 size)
        {
            if (sprite == null)
                return Panel(parent, name, anchor, pivot, pos, size, DeepBrown, 20, false, false);
            Image panel = Image(parent, name, sprite, Color.white);
            Place(panel.rectTransform, anchor, pivot, pos, size);
            panel.raycastTarget = true;
            return panel;
        }

        public static Button ArtButton(Transform parent, string name, string label, Sprite sprite,
            Vector2 anchor, Vector2 pivot, Vector2 pos, Vector2 size, Color foreground,
            int fontSize, Action onClick, Font font = null)
        {
            Button button = Button(parent, name, label, anchor, pivot, pos, size,
                Color.white, foreground, fontSize, onClick, false, 20, font);
            if (sprite != null)
            {
                Image face = button.targetGraphic as Image;
                face.sprite = sprite;
                face.type = sprite.border == Vector4.zero ? UnityEngine.UI.Image.Type.Simple :
                    UnityEngine.UI.Image.Type.Sliced;
            }
            return button;
        }

        public static Text Label(Transform parent, string name, string logicalText, int fontSize, Color color,
            TextAnchor alignment, Vector2 anchor, Vector2 pivot, Vector2 pos, Vector2 size, Font font = null, bool shadow = true)
        {
            RectTransform rt = NewRect(parent, name);
            Text text = rt.gameObject.AddComponent<Text>();
            text.font = font != null ? font : BodyFont;
            text.fontSize = fontSize;
            text.color = color;
            text.alignment = alignment;
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            text.verticalOverflow = VerticalWrapMode.Overflow;
            text.raycastTarget = false;
            text.supportRichText = false;
            text.lineSpacing = 1.08f;
            if (shadow)
            {
                Shadow sh = rt.gameObject.AddComponent<Shadow>();
                sh.effectColor = new Color(0f, 0f, 0f, 0.35f);
                sh.effectDistance = new Vector2(1.5f, -2f);
            }
            Place(rt, anchor, pivot, pos, size);
            SetLabel(text, logicalText);
            return text;
        }

        public static void SetLabel(Text text, string logicalText)
        {
            if (text == null) return;
            float width = text.rectTransform.rect.width;
            if (text.font == null || width <= 0f)
            {
                text.text = ArabicText.ForDisplay(logicalText);
                return;
            }

            // Measure visually shaped candidates, but break the logical paragraph
            // first. Legacy Text must not wrap an RTL string a second time.
            TextGenerationSettings settings = text.GetGenerationSettings(Vector2.zero);
            settings.horizontalOverflow = HorizontalWrapMode.Overflow;
            settings.verticalOverflow = VerticalWrapMode.Overflow;
            float pixelsPerUnit = Mathf.Max(0.0001f, text.pixelsPerUnit);
            text.text = ArabicText.ForDisplayWrapped(logicalText, Mathf.Max(1f, width - 2f),
                visual => text.cachedTextGeneratorForLayout.GetPreferredWidth(visual, settings) / pixelsPerUnit);
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
        }

        public static Button Button(Transform parent, string name, string logicalLabel, Vector2 anchor, Vector2 pivot,
            Vector2 pos, Vector2 size, Color bg, Color fg, int fontSize, Action onClick,
            bool goldBorder = false, int radius = 22, Font font = null)
        {
            if (goldBorder)
            {
                Image border = Image(parent, name + " Border", Rounded(radius), Gold);
                Place(border.rectTransform, anchor, pivot, pos, size + new Vector2(7f, 7f));
            }

            RectTransform rt = NewRect(parent, name);
            Image image = rt.gameObject.AddComponent<Image>();
            image.sprite = Rounded(radius);
            image.type = UnityEngine.UI.Image.Type.Sliced;
            image.color = bg;
            image.raycastTarget = true;
            Place(rt, anchor, pivot, pos, size);

            Button button = rt.gameObject.AddComponent<Button>();
            button.targetGraphic = image;
            button.navigation = new Navigation { mode = Navigation.Mode.None };
            ColorBlock block = button.colors;
            block.normalColor = Color.white;
            block.highlightedColor = new Color(1.08f, 1.08f, 1.08f, 1f);
            block.pressedColor = new Color(0.82f, 0.82f, 0.82f, 1f);
            block.selectedColor = Color.white;
            block.disabledColor = new Color(0.55f, 0.55f, 0.55f, 0.55f);
            block.fadeDuration = 0.08f;
            button.colors = block;
            if (onClick != null)
            {
                button.onClick.AddListener(() =>
                {
                    AnyButtonClicked?.Invoke();
                    onClick();
                });
            }
            rt.gameObject.AddComponent<PressFx>();

            Label(rt, "Label", logicalLabel, fontSize, fg, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, size - new Vector2(24f, 8f), font);
            return button;
        }

        public static Image FullImage(Transform parent, string name, Sprite sprite, Color color, bool preserveAspect = false)
        {
            Image image = Image(parent, name, sprite, color);
            Stretch(image.rectTransform);
            image.preserveAspect = preserveAspect;
            return image;
        }

        public static Image Card(Transform parent, string name, Sprite sprite, Vector2 anchor, Vector2 pivot,
            Vector2 pos, Vector2 size)
        {
            Image image = Image(parent, name, sprite, Color.white);
            image.preserveAspect = true;
            Place(image.rectTransform, anchor, pivot, pos, size);
            return image;
        }

        public static Sprite Rounded(int radius)
        {
            if (RoundedCache.TryGetValue(radius, out Sprite cached)) return cached;

            int size = 64;
            int r = Mathf.Clamp(radius, 2, 30);
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            tex.name = "rounded_" + r;
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Bilinear;
            Color32[] pixels = new Color32[size * size];
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float px = x + 0.5f, py = y + 0.5f;
                    float cx = Mathf.Clamp(px, r, size - r);
                    float cy = Mathf.Clamp(py, r, size - r);
                    float d = Vector2.Distance(new Vector2(px, py), new Vector2(cx, cy));
                    float a = Mathf.Clamp01(r - d + 0.5f);
                    pixels[y * size + x] = new Color32(255, 255, 255, (byte)(a * 255f));
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, true);
            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f, 0,
                SpriteMeshType.FullRect, new Vector4(r, r, r, r));
            sprite.name = "rounded_" + r;
            RoundedCache[radius] = sprite;
            return sprite;
        }

        public static Sprite White()
        {
            if (_white != null) return _white;
            Texture2D tex = new Texture2D(4, 4, TextureFormat.RGBA32, false);
            Color32[] p = new Color32[16];
            for (int i = 0; i < 16; i++) p[i] = new Color32(255, 255, 255, 255);
            tex.SetPixels32(p);
            tex.Apply(false, true);
            _white = Sprite.Create(tex, new Rect(0, 0, 4, 4), new Vector2(0.5f, 0.5f), 100f);
            return _white;
        }

        public static Sprite Circle()
        {
            if (_circle != null) return _circle;
            _circle = MakeCircle(128, false);
            return _circle;
        }

        public static Sprite Ring()
        {
            if (_ring != null) return _ring;
            _ring = MakeCircle(128, true);
            return _ring;
        }

        private static Sprite MakeCircle(int size, bool ring)
        {
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Bilinear;
            Color32[] pixels = new Color32[size * size];
            float c = size * 0.5f;
            float outer = size * 0.5f - 1f;
            float inner = outer - (ring ? size * 0.07f : 0f);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(c, c));
                    float a = ring
                        ? Mathf.Clamp01(outer - d + 0.5f) * Mathf.Clamp01(d - inner + 0.5f)
                        : Mathf.Clamp01(outer - d + 0.5f);
                    pixels[y * size + x] = new Color32(255, 255, 255, (byte)(a * 255f));
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, true);
            Sprite s = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
            s.name = ring ? "ring" : "circle";
            return s;
        }

        public static Sprite SuitIcon(int suit)
        {
            if (_suitIcons == null) _suitIcons = new Sprite[4];
            if (suit < 0 || suit > 3) return null;
            if (_suitIcons[suit] != null) return _suitIcons[suit];

            // Exact icons referenced by the original phone Baloot scene's
            // four Hokom buttons. See RecoveryReports/ui-assets.json.
            string[] suitNames = { "spade", "heart", "club", "diamond" };
            Texture2D recovered = Resources.Load<Texture2D>("Art/suits/" + suitNames[suit]);
            if (recovered != null)
            {
                _suitIcons[suit] = Sprite.Create(recovered,
                    new Rect(0f, 0f, recovered.width, recovered.height),
                    new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect);
                _suitIcons[suit].name = "recovered_suit_" + suitNames[suit];
                return _suitIcons[suit];
            }

            const int size = 128;
            Texture2D tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.filterMode = FilterMode.Bilinear;
            Color32[] pixels = new Color32[size * size];
            Color32 ink = suit == 1 || suit == 3
                ? new Color32(166, 28, 25, 255)
                : new Color32(43, 32, 20, 255);
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float alpha = 0f;
                    // 2x2 supersampling for smooth edges.
                    for (int sy = 0; sy < 2; sy++)
                    {
                        for (int sx = 0; sx < 2; sx++)
                        {
                            float nx = ((x + (sx + 0.5f) * 0.5f) / size) * 2f - 1f;
                            float ny = ((y + (sy + 0.5f) * 0.5f) / size) * 2f - 1f;
                            if (InsideSuit(suit, nx, ny)) alpha += 0.25f;
                        }
                    }
                    pixels[y * size + x] = new Color32(ink.r, ink.g, ink.b, (byte)(Mathf.Clamp01(alpha) * 255f));
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, true);
            _suitIcons[suit] = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
            return _suitIcons[suit];
        }

        private static bool InsideSuit(int suit, float x, float y)
        {
            switch (suit)
            {
                case 0: // spade: upside-down heart + stem
                    if (y < -0.55f && Mathf.Abs(x) < 0.16f && y > -0.92f) return true;
                    return Heart(x, -y + 0.05f, 1.0f);
                case 1: // heart
                    return Heart(x, y + 0.06f, 1.0f);
                case 2: // club: three circles + stem
                    if (y < -0.45f && Mathf.Abs(x) < 0.13f && y > -0.9f) return true;
                    if (Circle2(x, y, -0.34f, -0.18f, 0.31f)) return true;
                    if (Circle2(x, y, 0.34f, -0.18f, 0.31f)) return true;
                    if (Circle2(x, y, 0f, 0.28f, 0.32f)) return true;
                    return false;
                default: // diamond
                    return Mathf.Abs(x) * 1.15f + Mathf.Abs(y) * 1.05f <= 0.72f;
            }
        }

        private static bool Circle2(float x, float y, float cx, float cy, float r)
        {
            float dx = x - cx, dy = y - cy;
            return dx * dx + dy * dy <= r * r;
        }

        private static bool Heart(float x, float y, float scale)
        {
            float xx = x / scale;
            float yy = y / scale;
            // Two lobes plus a triangular point.
            if (Circle2(xx, yy, -0.36f, 0.28f, 0.43f)) return true;
            if (Circle2(xx, yy, 0.36f, 0.28f, 0.43f)) return true;
            return yy <= 0.28f && yy >= -0.85f && Mathf.Abs(xx) <= (0.74f * (yy + 0.85f) / 1.13f);
        }

        public static Color Alpha(Color c, float a)
        {
            c.a = a;
            return c;
        }
    }

    /// <summary>Short scale-in used when a card or dialog first appears.</summary>
    public sealed class PopIn : MonoBehaviour
    {
        public float Delay;
        public float Duration = 0.22f;
        public float From = 0.72f;

        private float _time;

        private void OnEnable()
        {
            _time = -Delay;
            transform.localScale = Vector3.one * From;
        }

        private void Update()
        {
            _time += Time.unscaledDeltaTime;
            if (_time < 0f) return;
            float k = Mathf.Clamp01(_time / Duration);
            // Back-out easing, clamped so the overshoot stays subtle.
            float e = 1f + 1.70158f * Mathf.Pow(k - 1f, 3f) + 1.70158f * Mathf.Pow(k - 1f, 2f);
            float s = Mathf.LerpUnclamped(From, 1f, e);
            transform.localScale = Vector3.one * s;
            if (k >= 1f)
            {
                transform.localScale = Vector3.one;
                Destroy(this);
            }
        }
    }

    public sealed class PressFx : MonoBehaviour, IPointerDownHandler, IPointerUpHandler, IPointerExitHandler
    {
        private Vector3 _base = Vector3.one;
        private bool _down;

        private void Awake() { _base = transform.localScale; }

        public void OnPointerDown(PointerEventData eventData)
        {
            _down = true;
            transform.localScale = _base * 0.96f;
        }

        public void OnPointerUp(PointerEventData eventData)
        {
            _down = false;
            transform.localScale = _base;
        }

        public void OnPointerExit(PointerEventData eventData)
        {
            if (_down) { _down = false; transform.localScale = _base; }
        }
    }
}
