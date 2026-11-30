using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Microsoft.Win32;
using Forms = System.Windows.Forms;
using WpfPath = System.Windows.Shapes.Path;

namespace FloraLeafSetup
{
    public class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        private static Mutex _mutex;

        [STAThread]
        public static void Main(string[] args)
        {
            try { SetProcessDPIAware(); } catch { }

            bool isUninstall = false;
            string installerPath = "";
            string defaultDir = System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", "FloraLeaf");
            string installMode = "CurrentUser";
            string screenshotDir = "";
            string nsisTempDir = "";

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (string.Equals(a, "--uninstall", StringComparison.OrdinalIgnoreCase))
                    isUninstall = true;
                else if (string.Equals(a, "--installer", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    installerPath = args[++i];
                else if (string.Equals(a, "--default-dir", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    defaultDir = args[++i];
                else if (string.Equals(a, "--mode", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    installMode = args[++i];
                else if (string.Equals(a, "--screenshot", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    screenshotDir = args[++i];
                else if (string.Equals(a, "--cleanup", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    nsisTempDir = args[++i];
            }

            if (string.IsNullOrEmpty(screenshotDir))
            {
                bool createdNew;
                string mutexName = isUninstall ? "FloraLeafCustomUninstallUIMutex_v1" : "FloraLeafCustomSetupUIMutex_v1";
                _mutex = new Mutex(true, mutexName, out createdNew);
                if (!createdNew)
                {
                    try
                    {
                        Process current = Process.GetCurrentProcess();
                        foreach (Process p in Process.GetProcessesByName(current.ProcessName))
                        {
                            if (p.Id != current.Id && p.MainWindowHandle != IntPtr.Zero)
                            {
                                ShowWindow(p.MainWindowHandle, 9);
                                SetForegroundWindow(p.MainWindowHandle);
                                break;
                            }
                        }
                    }
                    catch { }
                    return;
                }
            }

            Application app = new Application();
            SetupWindow win = new SetupWindow(isUninstall, installerPath, defaultDir, installMode, screenshotDir);
            app.Run(win);

            if (isUninstall && string.IsNullOrEmpty(screenshotDir))
                RemoveUninstallerCopies(nsisTempDir);
        }

        // The uninstaller runs from temp copies (this window and the NSIS worker in %TEMP%\FloraLeafSetupUI,
        // plus NSIS's own %TEMP%\~nsu*.tmp copy). Once this process has exited, a hidden cmd removes those
        // folders, retrying every second for up to 30 s, so no part of the uninstaller is left behind.
        // Only folders that are plainly ours are touched.
        private static void RemoveUninstallerCopies(string nsisTempDir)
        {
            try
            {
                string temp = System.IO.Path.GetFullPath(System.IO.Path.GetTempPath()).TrimEnd('\\');
                var targets = new System.Collections.Generic.List<string>();

                string ownDir = System.IO.Path.GetDirectoryName(System.IO.Path.GetFullPath(Process.GetCurrentProcess().MainModule.FileName)).TrimEnd('\\');
                if (string.Equals(System.IO.Path.GetFileName(ownDir), "FloraLeafSetupUI", StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(System.IO.Path.GetDirectoryName(ownDir), temp, StringComparison.OrdinalIgnoreCase))
                    targets.Add(ownDir);

                if (!string.IsNullOrEmpty(nsisTempDir))
                {
                    string n = System.IO.Path.GetFullPath(nsisTempDir).TrimEnd('\\');
                    if (System.IO.Path.GetFileName(n).StartsWith("~nsu", StringComparison.OrdinalIgnoreCase) &&
                        string.Equals(System.IO.Path.GetDirectoryName(n), temp, StringComparison.OrdinalIgnoreCase))
                        targets.Add(n);
                }
                if (targets.Count == 0) return;

                Environment.CurrentDirectory = temp;
                string step = "ping 127.0.0.1 -n 2 >nul", done = "";
                foreach (string t in targets)
                {
                    step += " & rmdir /s /q \"" + t + "\" 2>nul";
                    done += "if not exist \"" + t + "\" ";
                }
                ProcessStartInfo psi = new ProcessStartInfo(System.IO.Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                    "/d /c for /l %i in (1,1,30) do @(" + step + " & " + done + "exit)");
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                psi.WorkingDirectory = temp;
                Process.Start(psi).Dispose();
            }
            catch { }
        }
    }

    public class SetupWindow : Window
    {
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern void SHChangeNotify(int wEventId, uint uFlags, string dwItem1, string dwItem2);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        private const int SHCNE_CREATE = 0x00000002;
        private const int SHCNE_DELETE = 0x00000004;
        private const int SHCNE_UPDATEDIR = 0x00001000;
        private const int SHCNE_UPDATEITEM = 0x00002000;
        private const int SHCNE_ASSOCCHANGED = 0x08000000;
        private const uint SHCNF_IDLIST = 0x0000;
        private const uint SHCNF_PATHW = 0x0005;
        private const uint SHCNF_FLUSH = 0x1000;

        private const string AppGuid = "cac2904a-01b9-592a-9315-47c09a4cc853";
        private const string InstallRegSubKey = @"Software\" + AppGuid;
        // Installed size of the WebView2-based app (exe, WebView2 SDK, editor files, this setup UI).
        private const int RequiredMb = 30;
        private const double ExpectedUnpackedBytes = RequiredMb * 0.92 * 1024 * 1024;
        private const string UninstallRegSubKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + AppGuid;

        private bool _isUninstallMode;
        private readonly string _installerPath;
        private string _installMode;
        private readonly string _screenshotDir;
        private readonly string _userDefaultDir;
        private readonly string _machineDefaultDir;
        private readonly string _uninstallTargetDir;
        private readonly BitmapSource _iconBmp;

        // Palette matching FloraLeaf styles.css + CapCut dark installer feel
        private static readonly Color ColBg = Color.FromRgb(12, 26, 38);          // #0c1a26
        private static readonly Color ColPanel = Color.FromRgb(18, 36, 47);       // #12242f
        private static readonly Color ColPanel2 = Color.FromRgb(24, 45, 58);      // #182d3a
        private static readonly Color ColPanel3 = Color.FromRgb(33, 58, 73);      // #213a49
        private static readonly Color ColLine = Color.FromRgb(39, 66, 79);        // #27424f
        private static readonly Color ColText = Color.FromRgb(230, 238, 240);     // #e6eef0
        private static readonly Color ColMuted = Color.FromRgb(147, 168, 177);    // #93a8b1
        private static readonly Color ColGreen = Color.FromRgb(135, 173, 57);     // #87AD39
        private static readonly Color ColGreenHi = Color.FromRgb(160, 198, 78);   // #a0c64e
        private static readonly Color ColOnGreen = Color.FromRgb(16, 32, 10);     // #10200a
        private static readonly Color ColPurple = Color.FromRgb(165, 111, 255);   // #A56FFF
        private static readonly Color ColPurpleHi = Color.FromRgb(187, 146, 255); // #bb92ff
        private static readonly Color ColDanger = Color.FromRgb(255, 107, 107);   // #ff6b6b
        private static readonly Color ColDangerDark = Color.FromRgb(220, 72, 72); // #dc4848
        private static readonly Color ColHitTransparent = Color.FromArgb(1, 255, 255, 255);

        private static SolidColorBrush BrushOf(Color c)
        {
            SolidColorBrush b = new SolidColorBrush(c);
            b.Freeze();
            return b;
        }

        private static bool IsInteractiveOrigin(DependencyObject dep)
        {
            while (dep != null)
            {
                if (dep is Button || dep is TextBox || dep is System.Windows.Controls.Primitives.ScrollBar)
                    return true;
                FrameworkElement fe = dep as FrameworkElement;
                if (fe != null && fe.Cursor == Cursors.Hand)
                    return true;
                dep = VisualTreeHelper.GetParent(dep);
            }
            return false;
        }

        private static void BindClick(UIElement el, Action onClick)
        {
            el.PreviewMouseLeftButtonDown += (s, e) =>
            {
                e.Handled = true;
                onClick();
            };
        }

        // UI State
        private bool _isExpanded = false;
        private bool _agreeLicense = true;
        private bool _optDesktopShortcut = true;
        private bool _optStartMenuShortcut = true;
        private bool _optAllUsers = false;
        private bool _optDeleteAppData = false;
        private bool _isInstalling = false;
        // FloraLeaf was already installed when Setup opened: every label says "Reinstall" instead of "Install"
        private bool _alreadyInstalled = false;
        private bool _isFinished = false;
        private int _currentSlide = 0;

        // Controls
        private Border _outerCard;
        private Grid _rootGrid;
        private TextBlock _headerSubtitle;
        private Grid _slideContainer;
        private StackPanel _dotsPanel;
        private Border[] _slideDots = new Border[4];
        private DispatcherTimer _slideTimer;
        private Border _minBtn;
        private Border _closeBtn;

        // Ready Panel Controls (Installer)
        private StackPanel _readyPanel;
        private Border _installBtn;
        private TextBlock _installBtnText;
        private Border _agreeCheckBox;
        private WpfPath _agreeCheckMark;
        private Border _moreBtn;
        private TextBlock _moreBtnText;
        private Border _customizeDrawer;
        private TextBox _pathBox;
        private Border _chkDesktopBox;
        private WpfPath _chkDesktopMark;
        private Border _chkStartMenuBox;
        private WpfPath _chkStartMenuMark;
        private Border _chkAllUsersBox;
        private WpfPath _chkAllUsersMark;

        // Ready Panel Controls (Uninstaller)
        private StackPanel _uninstallReadyPanel;
        private Border _chkDeleteDataBox;
        private WpfPath _chkDeleteDataMark;
        private TextBlock _uninstallErrorBanner;

        // Installing / Uninstalling Progress Panel Controls
        private StackPanel _installingPanel;
        private TextBlock _statusLabel;
        private TextBlock _percentLabel;
        private Grid _progressTrack;
        private Border _progressFill;
        private TextBlock _installingPathLabel;

        // Finished Panel Controls
        private StackPanel _finishedPanel;
        private TextBlock _finishedTitleLabel;
        private TextBlock _finishedPathLabel;
        private Border _startNowBtn;
        private TextBlock _startNowBtnText;
        private TextBlock _closeLinkLabel;

        // Overlays
        private Border _licenseModal;
        private Border _cancelModal;
        private TextBlock _errorBanner;

        private Process _workerProcess;
        private double _displayProgress = 0;
        private double _targetProgress = 0;
        private DispatcherTimer _progressAnimTimer;

        public SetupWindow(bool isUninstall, string installerPath, string defaultDir, string installMode, string screenshotDir)
        {
            _isUninstallMode = isUninstall;
            _installerPath = installerPath;
            _installMode = string.IsNullOrEmpty(installMode) ? "CurrentUser" : installMode;
            _screenshotDir = screenshotDir;

            string stdUserDir = System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "FloraLeaf");
            string stdMachineDir = System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "FloraLeaf");

            string regUserDir = ReadRegistryInstallLocation(RegistryHive.CurrentUser);
            string regMachineDir = ReadRegistryInstallLocation(RegistryHive.LocalMachine);

            if (!string.IsNullOrEmpty(regMachineDir) && IsInsideProgramFiles(regMachineDir))
                _machineDefaultDir = regMachineDir;
            else
                _machineDefaultDir = stdMachineDir;

            string cleanedDefaultDir = string.IsNullOrEmpty(defaultDir) ? "" : defaultDir.Trim().Trim('"');
            if (!string.IsNullOrEmpty(regUserDir) && !IsInsideProgramFiles(regUserDir))
                _userDefaultDir = regUserDir;
            else if (!string.IsNullOrEmpty(cleanedDefaultDir) && !IsInsideProgramFiles(cleanedDefaultDir))
                _userDefaultDir = cleanedDefaultDir;
            else
                _userDefaultDir = stdUserDir;

            bool hasMachineInstall = File.Exists(System.IO.Path.Combine(_machineDefaultDir, "FloraLeaf.exe")) ||
                                     (!string.IsNullOrEmpty(regMachineDir) && Directory.Exists(regMachineDir));
            bool hasUserInstall = File.Exists(System.IO.Path.Combine(_userDefaultDir, "FloraLeaf.exe"));
            _alreadyInstalled = hasUserInstall || File.Exists(System.IO.Path.Combine(_machineDefaultDir, "FloraLeaf.exe"));
            bool argIndicatesAll = string.Equals(_installMode, "all", StringComparison.OrdinalIgnoreCase) ||
                                   (!string.IsNullOrEmpty(cleanedDefaultDir) && IsInsideProgramFiles(cleanedDefaultDir));

            if (_isUninstallMode)
            {
                if (argIndicatesAll || hasMachineInstall)
                    _installMode = "all";
                _uninstallTargetDir = (hasMachineInstall && (!hasUserInstall || argIndicatesAll))
                    ? _machineDefaultDir
                    : (!string.IsNullOrEmpty(cleanedDefaultDir) && Directory.Exists(cleanedDefaultDir) ? cleanedDefaultDir : _userDefaultDir);
            }
            else
            {
                _optAllUsers = (hasMachineInstall && !hasUserInstall) || (argIndicatesAll && !hasUserInstall);
                _uninstallTargetDir = _userDefaultDir;
            }

            Title = _isUninstallMode ? "FloraLeaf Uninstaller" : "FloraLeaf Setup";
            Width = 656;
            Height = 480;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            FontFamily = new FontFamily("Segoe UI, Inter, Arial");
            UseLayoutRounding = true;
            SnapsToDevicePixels = true;

            _iconBmp = LoadEmbeddedImage("icon.png");
            if (_iconBmp != null)
                Icon = _iconBmp;

            BuildUI();

            _slideTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(3800) };
            _slideTimer.Tick += (s, e) =>
            {
                if (!_isUninstallMode)
                {
                    ShowSlide((_currentSlide + 1) % 4);
                }
            };
            if (!_isUninstallMode)
                _slideTimer.Start();

            if (!string.IsNullOrEmpty(_screenshotDir))
            {
                Loaded += async (s, e) =>
                {
                    await RunScreenshotSuite();
                    Close();
                };
            }
        }

        private void BuildUI()
        {
            Grid shadowWrapper = new Grid { Margin = new Thickness(18) };

            _outerCard = new Border
            {
                CornerRadius = new CornerRadius(14),
                Background = BrushOf(ColBg),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                Effect = new DropShadowEffect
                {
                    BlurRadius = 28,
                    ShadowDepth = 8,
                    Opacity = 0.68,
                    Color = Colors.Black,
                    Direction = 270
                }
            };

            _rootGrid = new Grid();
            _rootGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(256) }); // Hero area
            _rootGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Bottom action area

            // =================================================================
            // 1. TOP HERO SHOWCASE BANNER
            // =================================================================
            Border heroBorder = new Border
            {
                CornerRadius = new CornerRadius(13, 13, 0, 0),
                ClipToBounds = true,
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(0, 0, 0, 1)
            };

            LinearGradientBrush heroBg = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 1)
            };
            heroBg.GradientStops.Add(new GradientStop(Color.FromRgb(14, 31, 45), 0.0));
            heroBg.GradientStops.Add(new GradientStop(Color.FromRgb(18, 39, 54), 0.55));
            heroBg.GradientStops.Add(new GradientStop(Color.FromRgb(25, 34, 58), 1.0));
            heroBorder.Background = heroBg;

            // Only drag window when clicking on non-interactive background areas
            heroBorder.MouseLeftButtonDown += (s, e) =>
            {
                if (!e.Handled &&
                    e.ButtonState == MouseButtonState.Pressed &&
                    !IsInteractiveOrigin(e.OriginalSource as DependencyObject))
                {
                    try { DragMove(); } catch { }
                }
            };

            Grid heroGrid = new Grid();

            // Subtle decorative glowing ambient orbs
            Canvas bgDecor = new Canvas { IsHitTestVisible = false };
            Ellipse greenOrb = new Ellipse
            {
                Width = 260,
                Height = 260,
                Fill = new RadialGradientBrush(
                    Color.FromArgb(48, 135, 173, 57),
                    Color.FromArgb(0, 135, 173, 57))
            };
            Canvas.SetLeft(greenOrb, -60);
            Canvas.SetTop(greenOrb, -50);
            bgDecor.Children.Add(greenOrb);

            Ellipse purpleOrb = new Ellipse
            {
                Width = 280,
                Height = 280,
                Fill = new RadialGradientBrush(
                    Color.FromArgb(52, 165, 111, 255),
                    Color.FromArgb(0, 165, 111, 255))
            };
            Canvas.SetLeft(purpleOrb, 410);
            Canvas.SetTop(purpleOrb, -40);
            bgDecor.Children.Add(purpleOrb);
            heroGrid.Children.Add(bgDecor);

            // Hero layout: Header (top), Slide Content (middle), Dots (bottom)
            Grid heroContentGrid = new Grid();
            heroContentGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(48) });
            heroContentGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            heroContentGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(28) });

            // --- Title Bar ---
            Grid titleBar = new Grid { Margin = new Thickness(16, 8, 12, 0) };
            titleBar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            titleBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel brandRow = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center
            };

            if (_iconBmp != null)
            {
                Image logoImg = new Image
                {
                    Source = _iconBmp,
                    Width = 26,
                    Height = 26,
                    Margin = new Thickness(0, 0, 10, 0)
                };
                RenderOptions.SetBitmapScalingMode(logoImg, BitmapScalingMode.HighQuality);
                brandRow.Children.Add(logoImg);
            }

            brandRow.Children.Add(new TextBlock
            {
                Text = "FloraLeaf",
                Foreground = BrushOf(ColText),
                FontSize = 16,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = VerticalAlignment.Center
            });

            _headerSubtitle = new TextBlock
            {
                Text = _isUninstallMode ? "  •  Uninstall FloraLeaf" : "",
                Foreground = BrushOf(ColMuted),
                FontSize = 12,
                VerticalAlignment = VerticalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis,
                MaxWidth = 280,
                Margin = new Thickness(0, 0, 8, 0)
            };
            brandRow.Children.Add(_headerSubtitle);

            Grid.SetColumn(brandRow, 0);
            titleBar.Children.Add(brandRow);

            // Window controls (Minimize & Close) with solid hit-testing and MouseLeftButtonDown interception
            StackPanel winBtns = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center
            };

            _minBtn = CreateHeaderButton(false, () => { WindowState = WindowState.Minimized; });
            winBtns.Children.Add(_minBtn);

            _closeBtn = CreateHeaderButton(true, () => { RequestClose(); });
            winBtns.Children.Add(_closeBtn);

            Grid.SetColumn(winBtns, 1);
            titleBar.Children.Add(winBtns);

            Grid.SetRow(titleBar, 0);
            heroContentGrid.Children.Add(titleBar);

            // --- Slide Container ---
            _slideContainer = new Grid { Margin = new Thickness(24, 4, 24, 2) };
            Grid.SetRow(_slideContainer, 1);
            heroContentGrid.Children.Add(_slideContainer);

            // --- Carousel Dots ---
            _dotsPanel = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Visibility = _isUninstallMode ? Visibility.Hidden : Visibility.Visible
            };
            for (int i = 0; i < 4; i++)
            {
                int idx = i;
                Border dot = new Border
                {
                    Width = i == 0 ? 22 : 8,
                    Height = 6,
                    CornerRadius = new CornerRadius(3),
                    Margin = new Thickness(4, 0, 4, 0),
                    Background = i == 0 ? BrushOf(ColGreenHi) : BrushOf(ColPanel3),
                    Cursor = Cursors.Hand
                };
                BindClick(dot, () =>
                {
                    _slideTimer.Stop();
                    ShowSlide(idx);
                    _slideTimer.Start();
                });
                _slideDots[i] = dot;
                _dotsPanel.Children.Add(dot);
            }
            Grid.SetRow(_dotsPanel, 2);
            heroContentGrid.Children.Add(_dotsPanel);

            heroGrid.Children.Add(heroContentGrid);
            heroBorder.Child = heroGrid;
            Grid.SetRow(heroBorder, 0);
            _rootGrid.Children.Add(heroBorder);

            if (_isUninstallMode)
                ShowUninstallHero();
            else
                ShowSlide(0);

            // =================================================================
            // 2. BOTTOM ACTION AREA
            // =================================================================
            Grid bottomArea = new Grid { Margin = new Thickness(24, 18, 24, 16) };

            _readyPanel = BuildReadyPanel();
            _uninstallReadyPanel = BuildUninstallReadyPanel();
            _installingPanel = BuildInstallingPanel();
            _finishedPanel = BuildFinishedPanel();

            _readyPanel.Visibility = _isUninstallMode ? Visibility.Collapsed : Visibility.Visible;
            _uninstallReadyPanel.Visibility = _isUninstallMode ? Visibility.Visible : Visibility.Collapsed;
            _installingPanel.Visibility = Visibility.Collapsed;
            _finishedPanel.Visibility = Visibility.Collapsed;

            bottomArea.Children.Add(_readyPanel);
            bottomArea.Children.Add(_uninstallReadyPanel);
            bottomArea.Children.Add(_installingPanel);
            bottomArea.Children.Add(_finishedPanel);

            Grid.SetRow(bottomArea, 1);
            _rootGrid.Children.Add(bottomArea);

            // =================================================================
            // 3. MODAL OVERLAYS
            // =================================================================
            _licenseModal = BuildLicenseModal();
            _licenseModal.Visibility = Visibility.Collapsed;
            Grid.SetRowSpan(_licenseModal, 2);
            _rootGrid.Children.Add(_licenseModal);

            _cancelModal = BuildCancelModal();
            _cancelModal.Visibility = Visibility.Collapsed;
            Grid.SetRowSpan(_cancelModal, 2);
            _rootGrid.Children.Add(_cancelModal);

            _outerCard.Child = _rootGrid;
            shadowWrapper.Children.Add(_outerCard);
            Content = shadowWrapper;
        }

        private Border CreateHeaderButton(bool isClose, Action onClick)
        {
            Shape iconShape;
            if (isClose)
            {
                iconShape = new WpfPath
                {
                    Data = Geometry.Parse("M -4,-4 L 4,4 M 4,-4 L -4,4"),
                    Width = 9.6,
                    Height = 9.6,
                    Stroke = BrushOf(ColMuted),
                    StrokeThickness = 1.8,
                    StrokeStartLineCap = PenLineCap.Round,
                    StrokeEndLineCap = PenLineCap.Round,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                    Stretch = Stretch.Uniform,
                    IsHitTestVisible = false
                };
            }
            else
            {
                iconShape = new Rectangle
                {
                    Width = 10.0,
                    Height = 1.6,
                    RadiusX = 0.8,
                    RadiusY = 0.8,
                    Fill = BrushOf(ColMuted),
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                    IsHitTestVisible = false
                };
            }

            Border btn = new Border
            {
                Width = 26,
                Height = 26,
                CornerRadius = new CornerRadius(5),
                Background = BrushOf(ColHitTransparent),
                Margin = new Thickness(4, 0, 0, 0),
                Cursor = Cursors.Hand,
                ToolTip = isClose ? "Close" : "Minimize",
                UseLayoutRounding = true,
                SnapsToDevicePixels = true,
                Child = iconShape
            };

            btn.MouseEnter += (s, e) =>
            {
                btn.Background = isClose ? new SolidColorBrush(Color.FromArgb(220, 225, 70, 70)) : BrushOf(ColPanel3);
                if (isClose)
                    iconShape.Stroke = Brushes.White;
                else
                    iconShape.Fill = Brushes.White;
            };
            btn.MouseLeave += (s, e) =>
            {
                btn.Background = BrushOf(ColHitTransparent);
                if (isClose)
                    iconShape.Stroke = BrushOf(ColMuted);
                else
                    iconShape.Fill = BrushOf(ColMuted);
            };

            BindClick(btn, onClick);
            return btn;
        }

        private void ShowUninstallHero()
        {
            _slideContainer.Children.Clear();

            Grid slideGrid = new Grid();
            slideGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(240) });
            slideGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            // Left Visual Card for Uninstaller
            Border card = new Border
            {
                Height = 152,
                CornerRadius = new CornerRadius(10),
                Background = BrushOf(ColPanel),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                Padding = new Thickness(12),
                VerticalAlignment = VerticalAlignment.Center
            };

            StackPanel cardSp = new StackPanel
            {
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center
            };

            Grid iconWrap = new Grid
            {
                Width = 54,
                Height = 54,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 10)
            };
            if (_iconBmp != null)
            {
                Image appImg = new Image { Source = _iconBmp, Width = 50, Height = 50 };
                RenderOptions.SetBitmapScalingMode(appImg, BitmapScalingMode.HighQuality);
                iconWrap.Children.Add(appImg);
            }
            Border badgeCircle = new Border
            {
                Width = 20,
                Height = 20,
                CornerRadius = new CornerRadius(10),
                Background = BrushOf(ColDangerDark),
                BorderBrush = BrushOf(ColPanel),
                BorderThickness = new Thickness(2),
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Bottom,
                UseLayoutRounding = true,
                SnapsToDevicePixels = true,
                Child = new Rectangle
                {
                    Width = 8,
                    Height = 2,
                    RadiusX = 1,
                    RadiusY = 1,
                    Fill = Brushes.White,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center
                }
            };
            iconWrap.Children.Add(badgeCircle);
            cardSp.Children.Add(iconWrap);

            cardSp.Children.Add(new TextBlock
            {
                Text = "FloraLeaf",
                Foreground = BrushOf(ColText),
                FontSize = 12.5,
                FontWeight = FontWeights.Bold,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 3)
            });

            cardSp.Children.Add(new TextBlock
            {
                Text = "Your exported videos & personal media files will not be deleted.",
                Foreground = BrushOf(ColGreenHi),
                FontSize = 10.5,
                TextWrapping = TextWrapping.Wrap,
                TextAlignment = TextAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center
            });

            card.Child = cardSp;
            Grid.SetColumn(card, 0);
            slideGrid.Children.Add(card);

            // Right Text Column for Uninstaller
            StackPanel textCol = new StackPanel
            {
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(20, 0, 0, 0)
            };

            Border pill = new Border
            {
                HorizontalAlignment = HorizontalAlignment.Left,
                Background = new SolidColorBrush(Color.FromArgb(40, 255, 107, 107)),
                BorderBrush = new SolidColorBrush(Color.FromArgb(100, 255, 107, 107)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(7, 2, 7, 2),
                Margin = new Thickness(0, 0, 0, 6),
                Child = new TextBlock
                {
                    Text = "UNINSTALL WIZARD",
                    Foreground = BrushOf(ColDanger),
                    FontSize = 10,
                    FontWeight = FontWeights.Bold
                }
            };
            textCol.Children.Add(pill);

            textCol.Children.Add(new TextBlock
            {
                Text = "Remove FloraLeaf from this PC?",
                Foreground = BrushOf(ColText),
                FontSize = 18,
                FontWeight = FontWeights.Bold,
                Margin = new Thickness(0, 0, 0, 6)
            });

            textCol.Children.Add(new TextBlock
            {
                Text = "Uninstalling will cleanly remove FloraLeaf and its system integrations from your computer:",
                Foreground = BrushOf(ColMuted),
                FontSize = 12,
                TextWrapping = TextWrapping.Wrap,
                LineHeight = 17,
                Margin = new Thickness(0, 0, 0, 8)
            });

            string[] bullets = new[]
            {
                "Core application binaries in installation folder",
                "Desktop & Start Menu shortcuts",
                ".flproj project file associations & registry keys"
            };
            foreach (string b in bullets)
            {
                StackPanel bRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 1.5, 0, 1.5) };
                bRow.Children.Add(new TextBlock
                {
                    Text = "✦ ",
                    Foreground = BrushOf(ColDanger),
                    FontSize = 11,
                    FontWeight = FontWeights.Bold
                });
                bRow.Children.Add(new TextBlock
                {
                    Text = b,
                    Foreground = BrushOf(ColText),
                    FontSize = 11.5
                });
                textCol.Children.Add(bRow);
            }

            Grid.SetColumn(textCol, 1);
            slideGrid.Children.Add(textCol);

            _slideContainer.Children.Add(slideGrid);
        }

        private void ShowSlide(int index)
        {
            _currentSlide = index;
            _slideContainer.Children.Clear();
            for (int i = 0; i < 4; i++)
            {
                if (_slideDots[i] != null)
                {
                    _slideDots[i].Width = (i == index) ? 22 : 8;
                    _slideDots[i].Background = (i == index) ? BrushOf(ColGreenHi) : BrushOf(ColPanel3);
                }
            }

            Grid slideGrid = new Grid();
            slideGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(240) });
            slideGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            Border previewGraphic = BuildSlideGraphic(index);
            Grid.SetColumn(previewGraphic, 0);
            slideGrid.Children.Add(previewGraphic);

            StackPanel textCol = new StackPanel
            {
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(20, 0, 0, 0)
            };

            string badgeText, titleText, descText;
            string[] bullets;
            if (index == 0)
            {
                badgeText = "VIDEO EDITING";
                titleText = "Multi-Track Timeline & Effects";
                descText = "Frame-accurate video & audio editing with real-time WebGL shaders, chroma key, color grading, and keyframe animation.";
                bullets = new[] { "Multi-layer video, audio & text tracks", "Built-in transitions, filters & stickers", "Hardware-accelerated MP4, WebM & GIF export" };
            }
            else if (index == 1)
            {
                badgeText = "MOTION GRAPHICS";
                titleText = "Make Graphics That Move";
                descText = "Pick a shape, choose how it copies, add a move. Animated titles, loaders, backgrounds and charts, right on your timeline.";
                bullets = new[] { "44 ready-made animations to start from", "Moving words, charts, counters & wipes", "Exports together with your video" };
            }
            else if (index == 2)
            {
                badgeText = "100% OFFLINE & PRIVATE";
                titleText = "No Login. No Cloud. No Watermark.";
                descText = "FloraLeaf runs entirely on your computer. Your footage, audio, and projects never leave your local drive.";
                bullets = new[] { "Zero watermarks on any export resolution", "No account or internet connection required", "MIT open-source license with full local control" };
            }
            else
            {
                badgeText = "CAPTURE & AUDIO";
                titleText = "Record, Clean Up, Export";
                descText = "Record your voice, webcam or screen straight into a project, clean up the audio, and export to MP4, WebM or GIF.";
                bullets = new[] { "Voiceover, webcam & screen recording", "Waveforms and a live level meter", "Offline AI voice noise reduction (RNNoise)" };
            }

            Border pill = new Border
            {
                HorizontalAlignment = HorizontalAlignment.Left,
                Background = new SolidColorBrush(Color.FromArgb(40, 165, 111, 255)),
                BorderBrush = new SolidColorBrush(Color.FromArgb(100, 165, 111, 255)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(7, 2, 7, 2),
                Margin = new Thickness(0, 0, 0, 6),
                Child = new TextBlock
                {
                    Text = badgeText,
                    Foreground = BrushOf(ColPurpleHi),
                    FontSize = 10,
                    FontWeight = FontWeights.Bold
                }
            };
            textCol.Children.Add(pill);

            textCol.Children.Add(new TextBlock
            {
                Text = titleText,
                Foreground = BrushOf(ColText),
                FontSize = 18,
                FontWeight = FontWeights.Bold,
                Margin = new Thickness(0, 0, 0, 6)
            });

            textCol.Children.Add(new TextBlock
            {
                Text = descText,
                Foreground = BrushOf(ColMuted),
                FontSize = 12,
                TextWrapping = TextWrapping.Wrap,
                LineHeight = 17,
                Margin = new Thickness(0, 0, 0, 8)
            });

            foreach (string b in bullets)
            {
                StackPanel bRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 1.5, 0, 1.5) };
                bRow.Children.Add(new TextBlock
                {
                    Text = "✦ ",
                    Foreground = BrushOf(ColGreenHi),
                    FontSize = 11,
                    FontWeight = FontWeights.Bold
                });
                bRow.Children.Add(new TextBlock
                {
                    Text = b,
                    Foreground = BrushOf(ColText),
                    FontSize = 11.5
                });
                textCol.Children.Add(bRow);
            }

            Grid.SetColumn(textCol, 1);
            slideGrid.Children.Add(textCol);

            _slideContainer.Children.Add(slideGrid);
        }

        private Border BuildSlideGraphic(int index)
        {
            Border card = new Border
            {
                Height = 152,
                CornerRadius = new CornerRadius(10),
                Background = BrushOf(ColPanel),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                Padding = new Thickness(10),
                VerticalAlignment = VerticalAlignment.Center
            };

            if (index == 0)
            {
                Grid g = new Grid();
                g.RowDefinitions.Add(new RowDefinition { Height = new GridLength(68) });
                g.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

                Border monitor = new Border
                {
                    CornerRadius = new CornerRadius(6),
                    Background = new LinearGradientBrush(Color.FromRgb(20, 44, 58), Color.FromRgb(32, 26, 62), 35),
                    BorderBrush = BrushOf(ColLine),
                    BorderThickness = new Thickness(1),
                    Margin = new Thickness(0, 0, 0, 8)
                };
                Grid monGrid = new Grid();
                monGrid.Children.Add(new TextBlock
                {
                    Text = "▶  1080p 60fps Preview",
                    Foreground = BrushOf(ColGreenHi),
                    FontSize = 10.5,
                    FontWeight = FontWeights.SemiBold,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center
                });
                monitor.Child = monGrid;
                Grid.SetRow(monitor, 0);
                g.Children.Add(monitor);

                Grid tl = new Grid();
                StackPanel tracks = new StackPanel { VerticalAlignment = VerticalAlignment.Center };

                Grid t1 = new Grid { Height = 14, Margin = new Thickness(0, 0, 0, 4) };
                t1.Children.Add(new Border { CornerRadius = new CornerRadius(3), Background = BrushOf(ColPanel2) });
                t1.Children.Add(new Border
                {
                    CornerRadius = new CornerRadius(3),
                    Background = BrushOf(ColGreen),
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Width = 115,
                    Margin = new Thickness(12, 2, 0, 2)
                });
                t1.Children.Add(new Border
                {
                    CornerRadius = new CornerRadius(3),
                    Background = BrushOf(ColGreenHi),
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Width = 68,
                    Margin = new Thickness(131, 2, 0, 2)
                });
                tracks.Children.Add(t1);

                Grid t2 = new Grid { Height = 14, Margin = new Thickness(0, 0, 0, 4) };
                t2.Children.Add(new Border { CornerRadius = new CornerRadius(3), Background = BrushOf(ColPanel2) });
                t2.Children.Add(new Border
                {
                    CornerRadius = new CornerRadius(3),
                    Background = BrushOf(ColPurple),
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Width = 96,
                    Margin = new Thickness(42, 2, 0, 2)
                });
                tracks.Children.Add(t2);

                Grid t3 = new Grid { Height = 14 };
                t3.Children.Add(new Border { CornerRadius = new CornerRadius(3), Background = BrushOf(ColPanel2) });
                t3.Children.Add(new Border
                {
                    CornerRadius = new CornerRadius(3),
                    Background = new SolidColorBrush(Color.FromRgb(58, 152, 185)),
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Width = 175,
                    Margin = new Thickness(12, 2, 0, 2)
                });
                tracks.Children.Add(t3);

                tl.Children.Add(tracks);

                Border playhead = new Border
                {
                    Width = 2,
                    Background = Brushes.White,
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Margin = new Thickness(94, -4, 0, -2)
                };
                tl.Children.Add(playhead);

                Grid.SetRow(tl, 1);
                g.Children.Add(tl);
                card.Child = g;
            }
            else if (index == 1)
            {
                Canvas art = new Canvas { Width = 216, Height = 130, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };

                // A ring of copies that swell in a ripple, beside a chart growing from its baseline.
                for (int i = 0; i < 16; i++)
                {
                    double angle = i / 16.0 * Math.PI * 2 - Math.PI / 2;
                    double size = 5 + (0.5 + 0.5 * Math.Sin(i / 16.0 * Math.PI * 4)) * 11;
                    Ellipse copy = new Ellipse { Width = size, Height = size, Fill = BrushOf(i % 2 == 0 ? ColGreenHi : ColPurpleHi) };
                    Canvas.SetLeft(copy, 62 + Math.Cos(angle) * 46 - size / 2);
                    Canvas.SetTop(copy, 65 + Math.Sin(angle) * 46 - size / 2);
                    art.Children.Add(copy);
                }

                double[] heights = { 34, 62, 46, 88, 72 };
                for (int i = 0; i < heights.Length; i++)
                {
                    Rectangle bar = new Rectangle { Width = 12, Height = heights[i], RadiusX = 3, RadiusY = 3, Fill = BrushOf(i % 2 == 0 ? ColPurpleHi : ColGreenHi) };
                    Canvas.SetLeft(bar, 130 + i * 17);
                    Canvas.SetTop(bar, 110 - heights[i]);
                    art.Children.Add(bar);
                }

                card.Child = art;
            }
            else if (index == 2)
            {
                StackPanel sp = new StackPanel { VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center };

                Border shieldBadge = new Border
                {
                    Width = 54,
                    Height = 54,
                    CornerRadius = new CornerRadius(27),
                    Background = new SolidColorBrush(Color.FromArgb(45, 135, 173, 57)),
                    BorderBrush = BrushOf(ColGreenHi),
                    BorderThickness = new Thickness(1.5),
                    HorizontalAlignment = HorizontalAlignment.Center,
                    Margin = new Thickness(0, 0, 0, 10),
                    Child = new WpfPath
                    {
                        Data = Geometry.Parse("M 12,1 L 3,5 L 3,11 C 3,16.55 6.84,21.74 12,23 C 17.16,21.74 21,16.55 21,11 L 21,5 L 12,1 Z M 10,16 L 6,12 L 7.41,10.59 L 10,13.17 L 16.59,6.58 L 18,8 L 10,16 Z"),
                        Fill = BrushOf(ColGreenHi),
                        Width = 24,
                        Height = 24,
                        Stretch = Stretch.Uniform,
                        HorizontalAlignment = HorizontalAlignment.Center,
                        VerticalAlignment = VerticalAlignment.Center
                    }
                };
                sp.Children.Add(shieldBadge);

                sp.Children.Add(new TextBlock
                {
                    Text = "100% LOCAL & OFFLINE",
                    Foreground = BrushOf(ColGreenHi),
                    FontSize = 11.5,
                    FontWeight = FontWeights.Bold,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    Margin = new Thickness(0, 0, 0, 6)
                });

                WrapPanel tags = new WrapPanel { HorizontalAlignment = HorizontalAlignment.Center };
                foreach (string tag in new[] { "No Account", "No Watermark", "No Cloud" })
                {
                    tags.Children.Add(new Border
                    {
                        Background = BrushOf(ColPanel2),
                        BorderBrush = BrushOf(ColLine),
                        BorderThickness = new Thickness(1),
                        CornerRadius = new CornerRadius(5),
                        Padding = new Thickness(6, 2, 6, 2),
                        Margin = new Thickness(2),
                        Child = new TextBlock
                        {
                            Text = tag,
                            Foreground = BrushOf(ColText),
                            FontSize = 10
                        }
                    });
                }
                sp.Children.Add(tags);
                card.Child = sp;
            }
            else
            {
                StackPanel sp = new StackPanel { VerticalAlignment = VerticalAlignment.Center };

                string[][] tools = new[]
                {
                    new[] { "M 3,4 L 21,4 L 21,20 L 3,20 Z M 9.5,8.5 L 9.5,15.5 L 16,12 Z", "Video Editing & Motion", ".flproj" },
                    new[] { "M 13,2 L 4,14 L 11,14 L 10,22 L 20,10 L 13,10 Z", "Screen & Webcam Recording", "Capture" },
                    new[] { "M 12,2 A 3,3 0 0 1 15,5 L 15,11 A 3,3 0 0 1 9,11 L 9,5 A 3,3 0 0 1 12,2 Z M 5,11 L 7,11 A 5,5 0 0 0 17,11 L 19,11 A 7,7 0 0 1 13,17.9 L 13,21 L 11,21 L 11,17.9 A 7,7 0 0 1 5,11 Z", "RNNoise Voice Cleanup", "AI DSP" }
                };

                foreach (string[] t in tools)
                {
                    Grid row = new Grid { Margin = new Thickness(0, 3, 0, 3) };
                    Border rowBox = new Border
                    {
                        Background = BrushOf(ColPanel2),
                        BorderBrush = BrushOf(ColLine),
                        BorderThickness = new Thickness(1),
                        CornerRadius = new CornerRadius(6),
                        Padding = new Thickness(8, 6, 8, 6)
                    };
                    DockPanel dp = new DockPanel();
                    Border pill = new Border
                    {
                        Background = BrushOf(ColPanel3),
                        CornerRadius = new CornerRadius(4),
                        Padding = new Thickness(5, 1, 5, 1),
                        Child = new TextBlock { Text = t[2], Foreground = BrushOf(ColGreenHi), FontSize = 9.5, FontWeight = FontWeights.SemiBold }
                    };
                    DockPanel.SetDock(pill, Dock.Right);
                    dp.Children.Add(pill);

                    StackPanel leftRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
                    leftRow.Children.Add(new WpfPath
                    {
                        Data = Geometry.Parse(t[0]),
                        Fill = BrushOf(ColGreenHi),
                        Width = 13,
                        Height = 13,
                        Stretch = Stretch.Uniform,
                        VerticalAlignment = VerticalAlignment.Center,
                        Margin = new Thickness(0, 0, 8, 0)
                    });
                    leftRow.Children.Add(new TextBlock
                    {
                        Text = t[1],
                        Foreground = BrushOf(ColText),
                        FontSize = 11,
                        FontWeight = FontWeights.SemiBold,
                        VerticalAlignment = VerticalAlignment.Center
                    });
                    dp.Children.Add(leftRow);
                    rowBox.Child = dp;
                    row.Children.Add(rowBox);
                    sp.Children.Add(row);
                }

                card.Child = sp;
            }

            return card;
        }

        // =====================================================================
        // INSTALLER READY PANEL
        // =====================================================================
        private StackPanel BuildReadyPanel()
        {
            StackPanel panel = new StackPanel { VerticalAlignment = VerticalAlignment.Top };

            _errorBanner = new TextBlock
            {
                Foreground = BrushOf(ColDanger),
                FontSize = 12,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 8),
                Visibility = Visibility.Collapsed
            };
            panel.Children.Add(_errorBanner);

            LinearGradientBrush btnGrad = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 0)
            };
            btnGrad.GradientStops.Add(new GradientStop(ColGreen, 0.0));
            btnGrad.GradientStops.Add(new GradientStop(ColGreenHi, 1.0));

            StackPanel btnContent = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                IsHitTestVisible = false
            };

            WpfPath boltIcon = new WpfPath
            {
                Data = Geometry.Parse("M 7,1 L 1,9 L 6,9 L 5,15 L 12,6 L 7,6 Z"),
                Fill = BrushOf(ColOnGreen),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 1, 8, 0)
            };
            btnContent.Children.Add(boltIcon);

            bool alreadyInstalled = _alreadyInstalled;

            _installBtnText = new TextBlock
            {
                Text = alreadyInstalled ? "Reinstall Now" : "Install Now",
                Foreground = BrushOf(ColOnGreen),
                FontSize = 17,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = VerticalAlignment.Center
            };
            btnContent.Children.Add(_installBtnText);

            _installBtn = new Border
            {
                Width = 268,
                Height = 50,
                CornerRadius = new CornerRadius(12),
                Background = btnGrad,
                BorderBrush = new SolidColorBrush(Color.FromArgb(120, 215, 255, 140)),
                BorderThickness = new Thickness(1),
                HorizontalAlignment = HorizontalAlignment.Center,
                Cursor = Cursors.Hand,
                Margin = new Thickness(0, 4, 0, 18),
                Effect = new DropShadowEffect
                {
                    Color = ColGreen,
                    BlurRadius = 20,
                    ShadowDepth = 0,
                    Opacity = 0.42
                },
                Child = btnContent
            };

            _installBtn.MouseEnter += (s, e) =>
            {
                if (_agreeLicense)
                {
                    _installBtn.Opacity = 0.94;
                    _installBtn.Effect = new DropShadowEffect
                    {
                        Color = ColGreenHi,
                        BlurRadius = 26,
                        ShadowDepth = 0,
                        Opacity = 0.62
                    };
                }
            };
            _installBtn.MouseLeave += (s, e) =>
            {
                if (_agreeLicense)
                {
                    _installBtn.Opacity = 1.0;
                    _installBtn.Effect = new DropShadowEffect
                    {
                        Color = ColGreen,
                        BlurRadius = 20,
                        ShadowDepth = 0,
                        Opacity = 0.42
                    };
                }
            };
            BindClick(_installBtn, () =>
            {
                if (_agreeLicense && !_isInstalling)
                {
                    StartInstallation();
                }
            });

            panel.Children.Add(_installBtn);

            // Bottom Row: [✓] License Agreement (left)  |  Customize ⌄ (right)
            Grid footerRow = new Grid { Margin = new Thickness(4, 0, 4, 0) };
            footerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            footerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel licenseRow = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center
            };

            _agreeCheckMark = CreateCheckMark(false);
            _agreeCheckBox = new Border
            {
                Width = 16,
                Height = 16,
                CornerRadius = new CornerRadius(4),
                Background = BrushOf(ColGreen),
                BorderBrush = BrushOf(ColGreenHi),
                BorderThickness = new Thickness(1),
                Margin = new Thickness(0, 0, 8, 0),
                Cursor = Cursors.Hand,
                UseLayoutRounding = true,
                SnapsToDevicePixels = true,
                Child = _agreeCheckMark
            };

            Action toggleLicense = () => SetAgreeLicense(!_agreeLicense);
            BindClick(_agreeCheckBox, toggleLicense);
            licenseRow.Children.Add(_agreeCheckBox);

            TextBlock agreeLabel = new TextBlock
            {
                Text = "I agree to the ",
                Foreground = BrushOf(ColMuted),
                FontSize = 12.5,
                VerticalAlignment = VerticalAlignment.Center,
                Cursor = Cursors.Hand
            };
            BindClick(agreeLabel, toggleLicense);
            licenseRow.Children.Add(agreeLabel);

            TextBlock licenseLink = new TextBlock
            {
                Text = "FloraLeaf License Agreement",
                Foreground = BrushOf(ColGreenHi),
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                TextDecorations = TextDecorations.Underline,
                VerticalAlignment = VerticalAlignment.Center,
                Cursor = Cursors.Hand
            };
            licenseLink.MouseEnter += (s, e) => licenseLink.Foreground = BrushOf(ColPurpleHi);
            licenseLink.MouseLeave += (s, e) => licenseLink.Foreground = BrushOf(ColGreenHi);
            BindClick(licenseLink, () =>
            {
                _licenseModal.Visibility = Visibility.Visible;
            });
            licenseRow.Children.Add(licenseLink);

            Grid.SetColumn(licenseRow, 0);
            footerRow.Children.Add(licenseRow);

            _moreBtnText = new TextBlock
            {
                Text = "Customize  ⌄",
                Foreground = BrushOf(ColText),
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                VerticalAlignment = VerticalAlignment.Center,
                IsHitTestVisible = false
            };

            _moreBtn = new Border
            {
                Background = BrushOf(ColPanel2),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(12, 5, 12, 6),
                Cursor = Cursors.Hand,
                Child = _moreBtnText
            };
            _moreBtn.MouseEnter += (s, e) => _moreBtn.Background = BrushOf(ColPanel3);
            _moreBtn.MouseLeave += (s, e) => _moreBtn.Background = BrushOf(ColPanel2);
            BindClick(_moreBtn, () => ToggleCustomizeDrawer(!_isExpanded));

            Grid.SetColumn(_moreBtn, 1);
            footerRow.Children.Add(_moreBtn);

            panel.Children.Add(footerRow);

            _customizeDrawer = BuildCustomizeDrawer();
            _customizeDrawer.Visibility = Visibility.Collapsed;
            panel.Children.Add(_customizeDrawer);

            return panel;
        }

        // =====================================================================
        // UNINSTALLER READY PANEL
        // =====================================================================
        private StackPanel BuildUninstallReadyPanel()
        {
            StackPanel panel = new StackPanel { VerticalAlignment = VerticalAlignment.Top };

            _uninstallErrorBanner = new TextBlock
            {
                Foreground = BrushOf(ColDanger),
                FontSize = 12,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 6),
                Visibility = Visibility.Collapsed
            };
            panel.Children.Add(_uninstallErrorBanner);

            // Installed path & AppData toggle box
            Border infoBox = new Border
            {
                Background = BrushOf(ColPanel),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(9),
                Padding = new Thickness(14, 10, 14, 10),
                Margin = new Thickness(0, 0, 0, 14)
            };

            StackPanel infoSp = new StackPanel();
            DockPanel locRow = new DockPanel { Margin = new Thickness(0, 0, 0, 8), LastChildFill = true };
            TextBlock locHeader = new TextBlock
            {
                Text = "Location:  ",
                Foreground = BrushOf(ColMuted),
                FontSize = 11.5,
                FontWeight = FontWeights.SemiBold
            };
            DockPanel.SetDock(locHeader, Dock.Left);
            locRow.Children.Add(locHeader);

            TextBlock locVal = new TextBlock
            {
                Text = _uninstallTargetDir,
                Foreground = BrushOf(ColText),
                FontSize = 11.5,
                TextTrimming = TextTrimming.CharacterEllipsis,
                ToolTip = _uninstallTargetDir
            };
            locRow.Children.Add(locVal);
            infoSp.Children.Add(locRow);

            FrameworkElement delDataToggle = CreateOptionToggle(
                "Also delete local app settings, cached models & user templates (%APPDATA%\\FloraLeaf)",
                false,
                out _chkDeleteDataBox,
                out _chkDeleteDataMark,
                val => _optDeleteAppData = val,
                new Thickness(0));
            infoSp.Children.Add(delDataToggle);

            infoBox.Child = infoSp;
            panel.Children.Add(infoBox);

            // Side-by-side buttons: [Keep FloraLeaf]  [Uninstall FloraLeaf]
            StackPanel btnRow = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Center
            };

            LinearGradientBrush keepGrad = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 0)
            };
            keepGrad.GradientStops.Add(new GradientStop(ColGreen, 0.0));
            keepGrad.GradientStops.Add(new GradientStop(ColGreenHi, 1.0));

            Border keepBtn = new Border
            {
                Width = 200,
                Height = 44,
                CornerRadius = new CornerRadius(10),
                Background = keepGrad,
                BorderBrush = new SolidColorBrush(Color.FromArgb(120, 215, 255, 140)),
                BorderThickness = new Thickness(1),
                Margin = new Thickness(0, 0, 12, 0),
                Cursor = Cursors.Hand,
                Child = new TextBlock
                {
                    Text = "Keep FloraLeaf",
                    Foreground = BrushOf(ColOnGreen),
                    FontSize = 15,
                    FontWeight = FontWeights.Bold,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                    IsHitTestVisible = false
                }
            };
            keepBtn.MouseEnter += (s, e) => keepBtn.Opacity = 0.92;
            keepBtn.MouseLeave += (s, e) => keepBtn.Opacity = 1.0;
            BindClick(keepBtn, () => Close());
            btnRow.Children.Add(keepBtn);

            LinearGradientBrush uninstGrad = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 0)
            };
            uninstGrad.GradientStops.Add(new GradientStop(ColDangerDark, 0.0));
            uninstGrad.GradientStops.Add(new GradientStop(ColDanger, 1.0));

            StackPanel uninstContent = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                IsHitTestVisible = false
            };
            uninstContent.Children.Add(new WpfPath
            {
                Data = Geometry.Parse("M 3,4 L 13,4 M 5,4 L 5,2 L 11,2 L 11,4 M 4,4 L 4.8,14 L 11.2,14 L 12,4"),
                Stroke = Brushes.White,
                StrokeThickness = 1.5,
                StrokeLineJoin = PenLineJoin.Round,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 8, 0)
            });
            uninstContent.Children.Add(new TextBlock
            {
                Text = "Uninstall Now",
                Foreground = Brushes.White,
                FontSize = 15,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = VerticalAlignment.Center
            });

            Border uninstBtn = new Border
            {
                Width = 200,
                Height = 44,
                CornerRadius = new CornerRadius(10),
                Background = uninstGrad,
                BorderBrush = new SolidColorBrush(Color.FromArgb(120, 255, 160, 160)),
                BorderThickness = new Thickness(1),
                Cursor = Cursors.Hand,
                Effect = new DropShadowEffect
                {
                    Color = ColDangerDark,
                    BlurRadius = 18,
                    ShadowDepth = 0,
                    Opacity = 0.38
                },
                Child = uninstContent
            };
            uninstBtn.MouseEnter += (s, e) => uninstBtn.Opacity = 0.92;
            uninstBtn.MouseLeave += (s, e) => uninstBtn.Opacity = 1.0;
            BindClick(uninstBtn, () =>
            {
                if (!_isInstalling)
                    StartUninstallation();
            });
            btnRow.Children.Add(uninstBtn);

            panel.Children.Add(btnRow);
            return panel;
        }

        private void SetAgreeLicense(bool agree)
        {
            _agreeLicense = agree;
            _agreeCheckBox.Background = agree ? BrushOf(ColGreen) : BrushOf(ColPanel2);
            _agreeCheckBox.BorderBrush = agree ? BrushOf(ColGreenHi) : BrushOf(ColLine);
            _agreeCheckMark.Visibility = agree ? Visibility.Visible : Visibility.Collapsed;

            if (agree)
            {
                LinearGradientBrush btnGrad = new LinearGradientBrush
                {
                    StartPoint = new Point(0, 0),
                    EndPoint = new Point(1, 0)
                };
                btnGrad.GradientStops.Add(new GradientStop(ColGreen, 0.0));
                btnGrad.GradientStops.Add(new GradientStop(ColGreenHi, 1.0));
                _installBtn.Background = btnGrad;
                _installBtnText.Foreground = BrushOf(ColOnGreen);
                _installBtn.Cursor = Cursors.Hand;
                _installBtn.Effect = new DropShadowEffect
                {
                    Color = ColGreen,
                    BlurRadius = 20,
                    ShadowDepth = 0,
                    Opacity = 0.42
                };
            }
            else
            {
                _installBtn.Background = BrushOf(ColPanel3);
                _installBtnText.Foreground = BrushOf(ColMuted);
                _installBtn.Cursor = Cursors.No;
                _installBtn.Effect = null;
            }
        }

        private Border BuildCustomizeDrawer()
        {
            Border card = new Border
            {
                Background = BrushOf(ColPanel),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(14, 12, 14, 12),
                Margin = new Thickness(0, 14, 0, 0)
            };

            StackPanel sp = new StackPanel();

            Grid topRow = new Grid { Margin = new Thickness(0, 0, 0, 6) };
            topRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            topRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            topRow.Children.Add(new TextBlock
            {
                Text = "Installation Directory",
                Foreground = BrushOf(ColText),
                FontSize = 12,
                FontWeight = FontWeights.SemiBold
            });

            sp.Children.Add(topRow);

            Grid pathRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _pathBox = new TextBox
            {
                Text = _optAllUsers ? _machineDefaultDir : _userDefaultDir,
                Background = BrushOf(ColPanel2),
                Foreground = BrushOf(ColText),
                CaretBrush = BrushOf(ColGreenHi),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                Padding = new Thickness(9, 6, 9, 6),
                FontSize = 12,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            Grid.SetColumn(_pathBox, 0);
            pathRow.Children.Add(_pathBox);

            Border browseBtn = new Border
            {
                Background = BrushOf(ColPanel3),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(6),
                Padding = new Thickness(14, 6, 14, 6),
                Margin = new Thickness(8, 0, 0, 0),
                Cursor = Cursors.Hand,
                Child = new TextBlock
                {
                    Text = "Browse...",
                    Foreground = BrushOf(ColText),
                    FontSize = 12,
                    FontWeight = FontWeights.SemiBold,
                    IsHitTestVisible = false
                }
            };
            browseBtn.MouseEnter += (s, e) => browseBtn.Background = new SolidColorBrush(Color.FromRgb(43, 74, 92));
            browseBtn.MouseLeave += (s, e) => browseBtn.Background = BrushOf(ColPanel3);
            BindClick(browseBtn, () =>
            {
                using (Forms.FolderBrowserDialog dlg = new Forms.FolderBrowserDialog())
                {
                    dlg.Description = "Select folder where FloraLeaf will be installed:";
                    dlg.SelectedPath = _pathBox.Text;
                    if (dlg.ShowDialog() == Forms.DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                    {
                        string chosen = dlg.SelectedPath.Trim();
                        if (!chosen.EndsWith("FloraLeaf", StringComparison.OrdinalIgnoreCase))
                        {
                            chosen = System.IO.Path.Combine(chosen, "FloraLeaf");
                        }
                        _pathBox.Text = chosen;
                    }
                }
            });
            Grid.SetColumn(browseBtn, 1);
            pathRow.Children.Add(browseBtn);
            sp.Children.Add(pathRow);

            Grid optsGrid = new Grid { Margin = new Thickness(0, 2, 0, 0) };
            optsGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            optsGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            optsGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            optsGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            FrameworkElement togDesktop = CreateOptionToggle(
                "Create Desktop shortcut",
                true,
                out _chkDesktopBox,
                out _chkDesktopMark,
                val => _optDesktopShortcut = val,
                new Thickness(0, 2, 8, 2));
            Grid.SetRow(togDesktop, 0);
            Grid.SetColumn(togDesktop, 0);
            optsGrid.Children.Add(togDesktop);

            FrameworkElement togStart = CreateOptionToggle(
                "Create Start Menu shortcut",
                true,
                out _chkStartMenuBox,
                out _chkStartMenuMark,
                val => _optStartMenuShortcut = val,
                new Thickness(8, 2, 0, 2));
            Grid.SetRow(togStart, 0);
            Grid.SetColumn(togStart, 1);
            optsGrid.Children.Add(togStart);

            FrameworkElement togAllUsers = CreateOptionToggle(
                "Install for all users (system-wide)",
                _optAllUsers,
                out _chkAllUsersBox,
                out _chkAllUsersMark,
                val =>
                {
                    _optAllUsers = val;
                    if (val && string.Equals(_pathBox.Text, _userDefaultDir, StringComparison.OrdinalIgnoreCase))
                        _pathBox.Text = _machineDefaultDir;
                    else if (!val && string.Equals(_pathBox.Text, _machineDefaultDir, StringComparison.OrdinalIgnoreCase))
                        _pathBox.Text = _userDefaultDir;
                },
                new Thickness(0, 6, 0, 0));
            Grid.SetRow(togAllUsers, 1);
            Grid.SetColumn(togAllUsers, 0);
            Grid.SetColumnSpan(togAllUsers, 2);
            optsGrid.Children.Add(togAllUsers);

            sp.Children.Add(optsGrid);
            card.Child = sp;
            return card;
        }

        private FrameworkElement CreateOptionToggle(
            string labelText,
            bool initialVal,
            out Border boxOut,
            out WpfPath markOut,
            Action<bool> onChanged,
            Thickness? margin = null)
        {
            bool state = initialVal;
            WpfPath mark = CreateCheckMark(false);
            mark.Visibility = state ? Visibility.Visible : Visibility.Collapsed;

            Border box = new Border
            {
                Width = 16,
                Height = 16,
                CornerRadius = new CornerRadius(4),
                Background = state ? BrushOf(ColGreen) : BrushOf(ColPanel2),
                BorderBrush = state ? BrushOf(ColGreenHi) : BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                Margin = new Thickness(0, 1, 8, 0),
                VerticalAlignment = VerticalAlignment.Center,
                UseLayoutRounding = true,
                SnapsToDevicePixels = true,
                Child = mark,
                IsHitTestVisible = false
            };

            TextBlock lbl = new TextBlock
            {
                Text = labelText,
                Foreground = BrushOf(ColMuted),
                FontSize = 12,
                VerticalAlignment = VerticalAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                LineHeight = 16,
                IsHitTestVisible = false
            };

            Grid wrap = new Grid
            {
                Background = BrushOf(ColHitTransparent),
                Margin = margin ?? new Thickness(0, 2, 16, 2),
                Cursor = Cursors.Hand
            };
            wrap.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            wrap.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            Grid.SetColumn(box, 0);
            Grid.SetColumn(lbl, 1);
            wrap.Children.Add(box);
            wrap.Children.Add(lbl);

            Border localBox = box;
            WpfPath localMark = mark;
            BindClick(wrap, () =>
            {
                state = !state;
                localBox.Background = state ? BrushOf(ColGreen) : BrushOf(ColPanel2);
                localBox.BorderBrush = state ? BrushOf(ColGreenHi) : BrushOf(ColLine);
                localMark.Visibility = state ? Visibility.Visible : Visibility.Collapsed;
                onChanged(state);
            });

            boxOut = box;
            markOut = mark;
            return wrap;
        }

        private WpfPath CreateCheckMark(bool forCircle = false)
        {
            if (forCircle)
            {
                return new WpfPath
                {
                    Data = Geometry.Parse("M -4,0 L -1.2,3.2 L 4,-3.2"),
                    Stroke = BrushOf(ColOnGreen),
                    StrokeThickness = 2.4,
                    StrokeStartLineCap = PenLineCap.Round,
                    StrokeEndLineCap = PenLineCap.Round,
                    StrokeLineJoin = PenLineJoin.Round,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                    Stretch = Stretch.Uniform,
                    Width = 12.0,
                    Height = 9.5,
                    IsHitTestVisible = false
                };
            }
            return new WpfPath
            {
                Data = Geometry.Parse("M -4,0 L -1.2,3.2 L 4,-3.2"),
                Stroke = BrushOf(ColOnGreen),
                StrokeThickness = 1.8,
                StrokeStartLineCap = PenLineCap.Round,
                StrokeEndLineCap = PenLineCap.Round,
                StrokeLineJoin = PenLineJoin.Round,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Stretch = Stretch.Uniform,
                Width = 9.0,
                Height = 7.0,
                Margin = new Thickness(0.8, 0, 0, 0),
                IsHitTestVisible = false
            };
        }

        private void ToggleCustomizeDrawer(bool expand)
        {
            _isExpanded = expand;
            _customizeDrawer.Visibility = expand ? Visibility.Visible : Visibility.Collapsed;
            _moreBtnText.Text = expand ? "Customize  ⌃" : "Customize  ⌄";
            Height = expand ? 636 : 480;
        }

        // =====================================================================
        // INSTALLING / UNINSTALLING PROGRESS PANEL
        // =====================================================================
        private StackPanel BuildInstallingPanel()
        {
            StackPanel sp = new StackPanel
            {
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(8, 0, 8, 6)
            };

            Grid topRow = new Grid { Margin = new Thickness(0, 0, 0, 10) };
            topRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            topRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _statusLabel = new TextBlock
            {
                Text = "Preparing...",
                Foreground = BrushOf(ColText),
                FontSize = 14,
                FontWeight = FontWeights.SemiBold,
                VerticalAlignment = VerticalAlignment.Bottom
            };
            Grid.SetColumn(_statusLabel, 0);
            topRow.Children.Add(_statusLabel);

            _percentLabel = new TextBlock
            {
                Text = "0%",
                Foreground = BrushOf(ColGreenHi),
                FontSize = 20,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = VerticalAlignment.Bottom
            };
            Grid.SetColumn(_percentLabel, 1);
            topRow.Children.Add(_percentLabel);

            sp.Children.Add(topRow);

            _progressTrack = new Grid
            {
                Height = 12,
                UseLayoutRounding = true,
                SnapsToDevicePixels = true
            };

            Grid clipContainer = new Grid
            {
                UseLayoutRounding = true,
                SnapsToDevicePixels = true
            };
            clipContainer.SizeChanged += (s, e) =>
            {
                double w = Math.Max(2.0, e.NewSize.Width);
                double h = Math.Max(2.0, e.NewSize.Height);
                double r = Math.Max(1.0, (h - 1.0) / 2.0);
                clipContainer.Clip = new RectangleGeometry(new Rect(0.5, 0.5, w - 1.0, h - 1.0), r, r);
            };

            Border trackBg = new Border
            {
                CornerRadius = new CornerRadius(6),
                Background = BrushOf(ColPanel2),
                BorderThickness = new Thickness(0),
                UseLayoutRounding = true,
                SnapsToDevicePixels = true
            };
            clipContainer.Children.Add(trackBg);

            LinearGradientBrush progGrad = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 0)
            };
            progGrad.GradientStops.Add(new GradientStop(ColGreen, 0.0));
            progGrad.GradientStops.Add(new GradientStop(ColGreenHi, 0.6));
            progGrad.GradientStops.Add(new GradientStop(ColPurpleHi, 1.0));

            _progressFill = new Border
            {
                Width = 0,
                HorizontalAlignment = HorizontalAlignment.Left,
                VerticalAlignment = VerticalAlignment.Stretch,
                CornerRadius = new CornerRadius(6),
                Background = progGrad,
                BorderThickness = new Thickness(0),
                Visibility = Visibility.Hidden,
                UseLayoutRounding = true,
                SnapsToDevicePixels = true
            };
            clipContainer.Children.Add(_progressFill);

            _progressTrack.Children.Add(clipContainer);

            Border trackBorder = new Border
            {
                CornerRadius = new CornerRadius(6),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                Background = Brushes.Transparent,
                IsHitTestVisible = false,
                UseLayoutRounding = true,
                SnapsToDevicePixels = true
            };
            _progressTrack.Children.Add(trackBorder);

            sp.Children.Add(_progressTrack);

            _installingPathLabel = new TextBlock
            {
                Text = "",
                Foreground = BrushOf(ColMuted),
                FontSize = 11.5,
                Margin = new Thickness(0, 12, 0, 0),
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            sp.Children.Add(_installingPathLabel);

            return sp;
        }

        // =====================================================================
        // FINISHED PANEL (Shared by Installer & Uninstaller)
        // =====================================================================
        private StackPanel BuildFinishedPanel()
        {
            StackPanel sp = new StackPanel
            {
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center
            };

            StackPanel titleRow = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 6)
            };

            Border checkCircle = new Border
            {
                Width = 24,
                Height = 24,
                CornerRadius = new CornerRadius(12),
                Background = BrushOf(ColGreen),
                Margin = new Thickness(0, 0, 10, 0),
                VerticalAlignment = VerticalAlignment.Center,
                UseLayoutRounding = true,
                SnapsToDevicePixels = true,
                Child = CreateCheckMark(true)
            };
            titleRow.Children.Add(checkCircle);

            _finishedTitleLabel = new TextBlock
            {
                Text = _isUninstallMode
                    ? "FloraLeaf Has Been Uninstalled"
                    : _alreadyInstalled ? "FloraLeaf Reinstalled Successfully!" : "FloraLeaf Installed Successfully!",
                Foreground = BrushOf(ColText),
                FontSize = 16,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = VerticalAlignment.Center
            };
            titleRow.Children.Add(_finishedTitleLabel);
            sp.Children.Add(titleRow);

            _finishedPathLabel = new TextBlock
            {
                Text = _isUninstallMode
                    ? "All application files and shortcuts have been removed from your computer."
                    : "Ready to edit, play, and convert media 100% offline.",
                Foreground = BrushOf(ColMuted),
                FontSize = 12,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 16)
            };
            sp.Children.Add(_finishedPathLabel);

            LinearGradientBrush startGrad = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 0)
            };
            startGrad.GradientStops.Add(new GradientStop(ColGreen, 0.0));
            startGrad.GradientStops.Add(new GradientStop(ColGreenHi, 1.0));

            _startNowBtnText = new TextBlock
            {
                Text = _isUninstallMode ? "✓   Done" : "▶   Start FloraLeaf Now",
                Foreground = BrushOf(ColOnGreen),
                FontSize = 16,
                FontWeight = FontWeights.Bold,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                IsHitTestVisible = false
            };

            _startNowBtn = new Border
            {
                Width = _isUninstallMode ? 210 : 260,
                Height = 48,
                CornerRadius = new CornerRadius(12),
                Background = startGrad,
                BorderBrush = new SolidColorBrush(Color.FromArgb(120, 215, 255, 140)),
                BorderThickness = new Thickness(1),
                Cursor = Cursors.Hand,
                HorizontalAlignment = HorizontalAlignment.Center,
                Effect = new DropShadowEffect
                {
                    Color = ColGreen,
                    BlurRadius = 20,
                    ShadowDepth = 0,
                    Opacity = 0.45
                },
                Child = _startNowBtnText
            };
            _startNowBtn.MouseEnter += (s, e) => _startNowBtn.Opacity = 0.92;
            _startNowBtn.MouseLeave += (s, e) => _startNowBtn.Opacity = 1.0;
            BindClick(_startNowBtn, () =>
            {
                if (!_isUninstallMode)
                    LaunchInstalledApp();
                Close();
            });
            sp.Children.Add(_startNowBtn);

            _closeLinkLabel = new TextBlock
            {
                Text = "Close Installer",
                Foreground = BrushOf(ColMuted),
                FontSize = 12,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 10, 0, 0),
                Cursor = Cursors.Hand,
                Visibility = _isUninstallMode ? Visibility.Collapsed : Visibility.Visible
            };
            _closeLinkLabel.MouseEnter += (s, e) => _closeLinkLabel.Foreground = BrushOf(ColText);
            _closeLinkLabel.MouseLeave += (s, e) => _closeLinkLabel.Foreground = BrushOf(ColMuted);
            BindClick(_closeLinkLabel, () => Close());
            sp.Children.Add(_closeLinkLabel);

            return sp;
        }

        // =====================================================================
        // LICENSE AGREEMENT MODAL OVERLAY
        // =====================================================================
        private Border BuildLicenseModal()
        {
            Border overlay = new Border
            {
                CornerRadius = new CornerRadius(14),
                Background = BrushOf(ColBg),
                Padding = new Thickness(24, 18, 24, 18)
            };

            Grid g = new Grid();
            g.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            g.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            g.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            Grid hdr = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            hdr.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            hdr.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            hdr.Children.Add(new TextBlock
            {
                Text = "FloraLeaf License Agreement & Notices",
                Foreground = BrushOf(ColText),
                FontSize = 15,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = VerticalAlignment.Center
            });

            Border closeX = CreateHeaderButton(true, () => { _licenseModal.Visibility = Visibility.Collapsed; });
            Grid.SetColumn(closeX, 1);
            hdr.Children.Add(closeX);
            Grid.SetRow(hdr, 0);
            g.Children.Add(hdr);

            Border licContainer = new Border
            {
                Background = BrushOf(ColPanel),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(14, 12, 10, 12)
            };

            Grid scrollGrid = new Grid();
            scrollGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            scrollGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(8) });

            ScrollViewer sv = new ScrollViewer
            {
                VerticalScrollBarVisibility = ScrollBarVisibility.Hidden,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled
            };

            TextBlock licText = new TextBlock
            {
                Text = LoadEmbeddedText("license.txt"),
                Foreground = BrushOf(ColText),
                FontFamily = new FontFamily("Consolas, Segoe UI"),
                FontSize = 11.5,
                LineHeight = 17,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 10, 0)
            };
            sv.Content = licText;
            Grid.SetColumn(sv, 0);
            scrollGrid.Children.Add(sv);

            Border sbTrack = new Border
            {
                Width = 6,
                CornerRadius = new CornerRadius(3),
                Background = BrushOf(ColPanel2),
                VerticalAlignment = VerticalAlignment.Stretch
            };
            Border sbThumb = new Border
            {
                Width = 6,
                Height = 90,
                CornerRadius = new CornerRadius(3),
                Background = BrushOf(ColPanel3),
                VerticalAlignment = VerticalAlignment.Top
            };
            sbTrack.Child = sbThumb;
            Grid.SetColumn(sbTrack, 1);
            scrollGrid.Children.Add(sbTrack);

            sv.ScrollChanged += (s, e) =>
            {
                if (sv.ScrollableHeight > 0 && sbTrack.ActualHeight > 20)
                {
                    double ratio = sv.ViewportHeight / (sv.ViewportHeight + sv.ScrollableHeight);
                    double thumbH = Math.Max(30, sbTrack.ActualHeight * ratio);
                    sbThumb.Height = thumbH;
                    double maxTop = Math.Max(0, sbTrack.ActualHeight - thumbH);
                    double top = (sv.VerticalOffset / sv.ScrollableHeight) * maxTop;
                    sbThumb.Margin = new Thickness(0, top, 0, 0);
                }
            };
            licContainer.PreviewMouseWheel += (s, e) =>
            {
                sv.ScrollToVerticalOffset(sv.VerticalOffset - (e.Delta / 2.5));
                e.Handled = true;
            };
            Action<MouseEventArgs> scrollFromMouse = (e) =>
            {
                if (sv.ScrollableHeight > 0 && sbTrack.ActualHeight > 20)
                {
                    Point pt = e.GetPosition(sbTrack);
                    double ratio = Math.Max(0, Math.Min(1, pt.Y / sbTrack.ActualHeight));
                    sv.ScrollToVerticalOffset(ratio * sv.ScrollableHeight);
                }
            };
            sbTrack.Cursor = Cursors.Hand;
            sbTrack.MouseLeftButtonDown += (s, e) => { sbTrack.CaptureMouse(); scrollFromMouse(e); e.Handled = true; };
            sbTrack.MouseMove += (s, e) => { if (sbTrack.IsMouseCaptured && e.LeftButton == MouseButtonState.Pressed) scrollFromMouse(e); };
            sbTrack.MouseLeftButtonUp += (s, e) => { if (sbTrack.IsMouseCaptured) sbTrack.ReleaseMouseCapture(); };

            licContainer.Child = scrollGrid;

            Grid.SetRow(licContainer, 1);
            g.Children.Add(licContainer);

            StackPanel ftr = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right,
                Margin = new Thickness(0, 12, 0, 0)
            };

            Border declineBtn = new Border
            {
                Background = BrushOf(ColPanel3),
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(16, 7, 16, 7),
                Margin = new Thickness(0, 0, 10, 0),
                Cursor = Cursors.Hand,
                Child = new TextBlock { Text = "Decline", Foreground = BrushOf(ColText), FontSize = 12.5, FontWeight = FontWeights.SemiBold, IsHitTestVisible = false }
            };
            BindClick(declineBtn, () =>
            {
                SetAgreeLicense(false);
                _licenseModal.Visibility = Visibility.Collapsed;
            });
            ftr.Children.Add(declineBtn);

            Border acceptBtn = new Border
            {
                Background = BrushOf(ColGreen),
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(18, 7, 18, 7),
                Cursor = Cursors.Hand,
                Child = new TextBlock { Text = "I Agree", Foreground = BrushOf(ColOnGreen), FontSize = 12.5, FontWeight = FontWeights.Bold, IsHitTestVisible = false }
            };
            BindClick(acceptBtn, () =>
            {
                SetAgreeLicense(true);
                _licenseModal.Visibility = Visibility.Collapsed;
            });
            ftr.Children.Add(acceptBtn);

            Grid.SetRow(ftr, 2);
            g.Children.Add(ftr);

            overlay.Child = g;
            return overlay;
        }

        // =====================================================================
        // CANCEL CONFIRMATION OVERLAY
        // =====================================================================
        private Border BuildCancelModal()
        {
            Border overlay = new Border
            {
                CornerRadius = new CornerRadius(14),
                Background = new SolidColorBrush(Color.FromArgb(230, 10, 22, 32))
            };

            Border dialog = new Border
            {
                Width = 360,
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center,
                Background = BrushOf(ColPanel),
                BorderBrush = BrushOf(ColLine),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(22, 18, 22, 18)
            };

            StackPanel sp = new StackPanel();
            sp.Children.Add(new TextBlock
            {
                Text = _isUninstallMode ? "Cancel Uninstallation?" : _alreadyInstalled ? "Cancel Reinstallation?" : "Cancel Installation?",
                Foreground = BrushOf(ColText),
                FontSize = 15,
                FontWeight = FontWeights.Bold,
                Margin = new Thickness(0, 0, 0, 8)
            });
            sp.Children.Add(new TextBlock
            {
                Text = _isUninstallMode
                    ? "FloraLeaf is currently being removed. Are you sure you want to stop?"
                    : "FloraLeaf is currently being " + (_alreadyInstalled ? "reinstalled" : "installed") + ". Are you sure you want to stop the setup?",
                Foreground = BrushOf(ColMuted),
                FontSize = 12.5,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 18)
            });

            StackPanel btns = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right
            };

            Border keepGoing = new Border
            {
                Background = BrushOf(ColGreen),
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(14, 7, 14, 7),
                Margin = new Thickness(0, 0, 10, 0),
                Cursor = Cursors.Hand,
                Child = new TextBlock { Text = "Continue", Foreground = BrushOf(ColOnGreen), FontSize = 12, FontWeight = FontWeights.Bold, IsHitTestVisible = false }
            };
            BindClick(keepGoing, () => _cancelModal.Visibility = Visibility.Collapsed);
            btns.Children.Add(keepGoing);

            Border quitBtn = new Border
            {
                Background = BrushOf(ColPanel3),
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(14, 7, 14, 7),
                Cursor = Cursors.Hand,
                Child = new TextBlock { Text = "Stop & Exit", Foreground = BrushOf(ColDanger), FontSize = 12, FontWeight = FontWeights.SemiBold, IsHitTestVisible = false }
            };
            BindClick(quitBtn, () =>
            {
                try
                {
                    if (_workerProcess != null && !_workerProcess.HasExited)
                        _workerProcess.Kill();
                }
                catch { }
                Close();
            });
            btns.Children.Add(quitBtn);

            sp.Children.Add(btns);
            dialog.Child = sp;
            overlay.Child = dialog;
            return overlay;
        }

        private void RequestClose()
        {
            if (_isInstalling && !_isFinished)
            {
                _cancelModal.Visibility = Visibility.Visible;
            }
            else
            {
                Close();
            }
        }

        // =====================================================================
        // INSTALLATION EXECUTION & LIVE PROGRESS MONITORING
        // =====================================================================
        private void StartInstallation()
        {
            string targetDir = _pathBox.Text.Trim().Trim('"');
            if (string.IsNullOrEmpty(targetDir))
            {
                ShowError("Please select a valid installation directory.");
                return;
            }

            if (_isExpanded)
                ToggleCustomizeDrawer(false);

            _isInstalling = true;
            _readyPanel.Visibility = Visibility.Collapsed;
            _installingPanel.Visibility = Visibility.Visible;
            _installingPathLabel.Text = (_alreadyInstalled ? "Reinstalling to: " : "Installing to: ") + targetDir;

            _displayProgress = 0;
            _targetProgress = 3;
            UpdateProgressBarUI(1, "Preparing FloraLeaf installation...");

            StartProgressAnimationTimer();
            Task.Run(() => RunInstallerWorker(targetDir));
        }

        // =====================================================================
        // UNINSTALLATION EXECUTION & LIVE PROGRESS MONITORING
        // =====================================================================
        private void StartUninstallation()
        {
            string targetDir = _uninstallTargetDir;
            _isInstalling = true;
            _uninstallReadyPanel.Visibility = Visibility.Collapsed;
            _installingPanel.Visibility = Visibility.Visible;
            _installingPathLabel.Text = "Removing from: " + targetDir;

            _displayProgress = 0;
            _targetProgress = 6;
            UpdateProgressBarUI(2, "Closing running FloraLeaf processes...");

            StartProgressAnimationTimer();
            Task.Run(() => RunUninstallerWorker(targetDir));
        }

        private void StartProgressAnimationTimer()
        {
            if (_progressAnimTimer != null)
                _progressAnimTimer.Stop();

            _progressAnimTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(35) };
            _progressAnimTimer.Tick += (s, e) =>
            {
                if (_displayProgress < _targetProgress)
                {
                    double step = Math.Max(0.3, (_targetProgress - _displayProgress) * 0.18);
                    _displayProgress = Math.Min(_targetProgress, _displayProgress + step);
                    UpdateProgressBarWidth(_displayProgress);
                }
            };
            _progressAnimTimer.Start();
        }

        private void RunUninstallerWorker(string targetDir)
        {
            // Close running FloraLeaf instances first
            try
            {
                foreach (Process p in Process.GetProcessesByName("FloraLeaf"))
                {
                    try { p.Kill(); p.WaitForExit(2000); } catch { }
                }
            }
            catch { }

            if (string.IsNullOrEmpty(_installerPath) || !File.Exists(_installerPath))
            {
                SimulateInstallForPreview(targetDir);
                return;
            }

            long initialBytes = Math.Max(10 * 1024 * 1024, GetDirectorySizeFast(targetDir));

            bool isAllUsers = string.Equals(_installMode, "all", StringComparison.OrdinalIgnoreCase) ||
                              IsInsideProgramFiles(targetDir) ||
                              !string.IsNullOrEmpty(ReadRegistryInstallLocation(RegistryHive.LocalMachine));
            string args = "/S";
            args += isAllUsers ? " /allusers" : " /currentuser";
            if (_optDeleteAppData)
                args += " --delete-app-data";
            args += " _?=" + targetDir;

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = _installerPath,
                Arguments = args,
                WorkingDirectory = System.IO.Path.GetTempPath(),
                UseShellExecute = isAllUsers,
                CreateNoWindow = !isAllUsers
            };
            if (isAllUsers)
                psi.Verb = "runas";

            try
            {
                _workerProcess = Process.Start(psi);
            }
            catch (Exception ex)
            {
                Dispatcher.Invoke(() =>
                {
                    _isInstalling = false;
                    _progressAnimTimer.Stop();
                    _installingPanel.Visibility = Visibility.Collapsed;
                    _uninstallReadyPanel.Visibility = Visibility.Visible;
                    _uninstallErrorBanner.Text = "Uninstaller could not start: " + ex.Message;
                    _uninstallErrorBanner.Visibility = Visibility.Visible;
                });
                return;
            }

            while (_workerProcess != null && !_workerProcess.HasExited)
            {
                Thread.Sleep(100);
                try
                {
                    long remainingBytes = GetDirectorySizeFast(targetDir);
                    double removedRatio = Math.Max(0.0, Math.Min(1.0, 1.0 - ((double)remainingBytes / initialBytes)));
                    double pct = 10.0 + removedRatio * 82.0;
                    string msg = pct < 75 ? "Removing FloraLeaf application files..." : "Cleaning up shortcuts & registry entries...";
                    SetTargetProgress(pct, msg);
                }
                catch { }
            }

            // Clean up any leftover files, registry entries, and shortcuts across both user & machine scopes
            SetTargetProgress(96, "Finalizing cleanup...");
            try
            {
                if (Directory.Exists(targetDir))
                    Directory.Delete(targetDir, true);
            }
            catch { }
            try
            {
                if (Directory.Exists(_userDefaultDir) && File.Exists(System.IO.Path.Combine(_userDefaultDir, "Uninstall FloraLeaf.exe")))
                    Directory.Delete(_userDefaultDir, true);
            }
            catch { }
            try
            {
                if (Directory.Exists(_machineDefaultDir) && File.Exists(System.IO.Path.Combine(_machineDefaultDir, "Uninstall FloraLeaf.exe")))
                    Directory.Delete(_machineDefaultDir, true);
            }
            catch { }

            DeleteRegistryInstallKeys(RegistryHive.CurrentUser);
            DeleteRegistryInstallKeys(RegistryHive.LocalMachine);
            CleanupAllShortcuts();

            SetTargetProgress(100, "Uninstallation complete!");
            Thread.Sleep(350);

            Dispatcher.Invoke(() =>
            {
                _progressAnimTimer.Stop();
                UpdateProgressBarWidth(100);
                _isInstalling = false;
                _isFinished = true;
                _installingPanel.Visibility = Visibility.Collapsed;
                _finishedTitleLabel.Text = "FloraLeaf Has Been Uninstalled";
                _finishedPathLabel.Text = "All application files and shortcuts have been removed from your computer.";
                _startNowBtnText.Text = "✓   Done";
                _startNowBtn.Width = 210;
                _startNowBtn.Visibility = Visibility.Visible;
                _closeLinkLabel.Visibility = Visibility.Collapsed;
                _finishedPanel.Visibility = Visibility.Visible;
            });
        }

        private void RunInstallerWorker(string targetDir)
        {
            string statusFile = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "FloraLeafSetupUI", "worker-pluginsdir.txt");
            try
            {
                if (File.Exists(statusFile))
                    File.Delete(statusFile);
            }
            catch { }

            try
            {
                foreach (Process p in Process.GetProcessesByName("FloraLeaf"))
                {
                    try { p.Kill(); p.WaitForExit(2000); } catch { }
                }
            }
            catch { }

            if (string.IsNullOrEmpty(_installerPath) || !File.Exists(_installerPath))
            {
                SimulateInstallForPreview(targetDir);
                return;
            }

            bool installAllUsers = _optAllUsers || IsInsideProgramFiles(targetDir);
            CleanupBeforeInstall(targetDir, installAllUsers);

            string args = "/S";
            args += installAllUsers ? " /allusers" : " /currentuser";
            args += " --from-setup-ui";
            if (!_optDesktopShortcut)
                args += " --no-desktop-shortcut";
            if (!_optStartMenuShortcut)
                args += " --no-start-menu-shortcut";
            args += " /D=" + targetDir;

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = _installerPath,
                Arguments = args,
                UseShellExecute = installAllUsers,
                CreateNoWindow = !installAllUsers
            };
            if (installAllUsers)
                psi.Verb = "runas";

            try
            {
                _workerProcess = Process.Start(psi);
            }
            catch (Exception ex)
            {
                Dispatcher.Invoke(() =>
                {
                    _isInstalling = false;
                    _progressAnimTimer.Stop();
                    _installingPanel.Visibility = Visibility.Collapsed;
                    _readyPanel.Visibility = Visibility.Visible;
                    ShowError("Setup could not start: " + ex.Message);
                });
                return;
            }

            // The worker writes its temp folder to the status file when it starts, then
            // decompresses straight into the install folder, then writes "DONE".
            long startBytes = GetDirectorySizeFast(targetDir);
            bool started = false;

            while (_workerProcess != null && !_workerProcess.HasExited)
            {
                Thread.Sleep(80);

                try
                {
                    if (File.Exists(statusFile))
                    {
                        string content = File.ReadAllText(statusFile).Trim();
                        if (content == "DONE")
                        {
                            SetTargetProgress(97, "Registering shortcuts & .flproj file associations...");
                            continue;
                        }
                        if (!string.IsNullOrEmpty(content)) started = true;
                    }

                    long written = Math.Max(0, GetDirectorySizeFast(targetDir) - startBytes);
                    if (started && written > 256 * 1024)
                    {
                        double ratio = Math.Min(1.0, written / ExpectedUnpackedBytes);
                        SetTargetProgress(10.0 + ratio * 85.0, _alreadyInstalled ? "Reinstalling FloraLeaf application files..." : "Installing FloraLeaf application files...");
                        continue;
                    }

                    if (_targetProgress < 9)
                        SetTargetProgress(_targetProgress + 0.5, started ? "Decompressing FloraLeaf package..." : "Preparing FloraLeaf files...");
                }
                catch { }
            }

            int exitCode = 0;
            try { exitCode = _workerProcess != null ? _workerProcess.ExitCode : 0; } catch { }

            if (exitCode != 0)
            {
                Dispatcher.Invoke(() =>
                {
                    _isInstalling = false;
                    _progressAnimTimer.Stop();
                    _installingPanel.Visibility = Visibility.Collapsed;
                    _readyPanel.Visibility = Visibility.Visible;
                    ShowError((_alreadyInstalled ? "Reinstallation" : "Installation") + " did not complete (Code " + exitCode + "). Please check folder permissions.");
                });
                return;
            }

            EnsureShortcutsAfterInstall(targetDir, installAllUsers);

            SetTargetProgress(100, _alreadyInstalled ? "Reinstallation complete!" : "Installation complete!");
            Thread.Sleep(350);

            Dispatcher.Invoke(() =>
            {
                _progressAnimTimer.Stop();
                UpdateProgressBarWidth(100);
                _isInstalling = false;
                _isFinished = true;
                _installingPanel.Visibility = Visibility.Collapsed;
                _finishedTitleLabel.Text = _alreadyInstalled ? "FloraLeaf Reinstalled Successfully!" : "FloraLeaf Installed Successfully!";
                _finishedPathLabel.Text = (_alreadyInstalled ? "Reinstalled to " : "Installed to ") + targetDir;
                _startNowBtn.Visibility = Visibility.Visible;
                _closeLinkLabel.Text = "Close Installer";
                _finishedPanel.Visibility = Visibility.Visible;
            });
        }

        private void SimulateInstallForPreview(string targetDir)
        {
            string[] stages = _isUninstallMode
                ? new[]
                {
                    "Closing running FloraLeaf processes...",
                    "Removing FloraLeaf application files...",
                    "Cleaning up shortcuts & registry entries...",
                    "Finalizing cleanup..."
                }
                : new[]
                {
                    "Extracting setup archive...",
                    "Decompressing FloraLeaf package...",
                    "Installing FloraLeaf application files...",
                    "Creating shortcuts & registering .flproj files..."
                };

            for (int p = 4; p <= 100; p += 4)
            {
                Thread.Sleep(60);
                string msg = stages[Math.Min(stages.Length - 1, p / 28)];
                SetTargetProgress(p, msg);
            }
            Thread.Sleep(250);
            Dispatcher.Invoke(() =>
            {
                _progressAnimTimer.Stop();
                UpdateProgressBarWidth(100);
                _isInstalling = false;
                _isFinished = true;
                _installingPanel.Visibility = Visibility.Collapsed;
                _finishedPanel.Visibility = Visibility.Visible;
                if (!_isUninstallMode)
                    _finishedPathLabel.Text = (_alreadyInstalled ? "Reinstalled to " : "Installed to ") + targetDir;
            });
        }

        private void SetTargetProgress(double pct, string status)
        {
            Dispatcher.BeginInvoke(new Action(() =>
            {
                if (pct > _targetProgress)
                    _targetProgress = Math.Min(100, pct);
                _statusLabel.Text = status;
            }));
        }

        private void UpdateProgressBarUI(double pct, string status)
        {
            _statusLabel.Text = status;
            UpdateProgressBarWidth(pct);
        }

        private void UpdateProgressBarWidth(double pct)
        {
            double clamped = Math.Max(0, Math.Min(100, pct));
            _percentLabel.Text = ((int)Math.Round(clamped)) + "%";
            double trackWidth = _progressTrack.ActualWidth > 10 ? _progressTrack.ActualWidth : 556;
            if (clamped <= 0.1)
            {
                _progressFill.Width = 0;
                _progressFill.Visibility = Visibility.Hidden;
            }
            else
            {
                _progressFill.Visibility = Visibility.Visible;
                double rawWidth = (clamped / 100.0) * trackWidth;
                _progressFill.Width = Math.Min(trackWidth, Math.Max(12.0, rawWidth));
            }
        }

        private static bool IsInsideProgramFiles(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string full = System.IO.Path.GetFullPath(path.Trim().Trim('"'));
                string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
                if (!string.IsNullOrEmpty(pf) && full.StartsWith(pf, StringComparison.OrdinalIgnoreCase))
                    return true;
                if (!string.IsNullOrEmpty(pf86) && full.StartsWith(pf86, StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            catch { }
            return false;
        }

        private static string ReadRegistryInstallLocation(RegistryHive hive)
        {
            foreach (RegistryView view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            {
                try
                {
                    using (RegistryKey baseKey = RegistryKey.OpenBaseKey(hive, view))
                    using (RegistryKey subKey = baseKey.OpenSubKey(InstallRegSubKey, false))
                    {
                        if (subKey != null)
                        {
                            object val = subKey.GetValue("InstallLocation");
                            if (val != null)
                            {
                                string s = val.ToString().Trim().Trim('"');
                                if (!string.IsNullOrEmpty(s))
                                    return s;
                            }
                        }
                    }
                }
                catch { }
            }
            return "";
        }

        private static void DeleteRegistryInstallKeys(RegistryHive hive)
        {
            foreach (RegistryView view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            {
                try
                {
                    using (RegistryKey baseKey = RegistryKey.OpenBaseKey(hive, view))
                    {
                        try { baseKey.DeleteSubKeyTree(UninstallRegSubKey, false); } catch { }
                        try { baseKey.DeleteSubKeyTree(InstallRegSubKey, false); } catch { }
                    }
                }
                catch { }
            }
        }

        private void CleanupBeforeInstall(string targetDir, bool installAllUsers)
        {
            try
            {
                string regUserDir = ReadRegistryInstallLocation(RegistryHive.CurrentUser);
                if (!string.IsNullOrEmpty(regUserDir))
                {
                    string userUninst = System.IO.Path.Combine(regUserDir, "Uninstall FloraLeaf.exe");
                    if (installAllUsers || IsInsideProgramFiles(regUserDir) || !File.Exists(userUninst))
                    {
                        DeleteRegistryInstallKeys(RegistryHive.CurrentUser);
                    }
                }

                if (!installAllUsers)
                {
                    string publicDesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
                    string publicDesktopLnk = System.IO.Path.Combine(publicDesktopDir, "FloraLeaf.lnk");
                    string regMachineDir = ReadRegistryInstallLocation(RegistryHive.LocalMachine);

                    try
                    {
                        if (File.Exists(publicDesktopLnk))
                            File.Delete(publicDesktopLnk);
                    }
                    catch { }

                    // If an All-Users installation or Public Desktop shortcut exists when switching to Current-User,
                    // run the previous All-Users uninstaller so Public shortcuts and HKLM entries are removed cleanly.
                    string machineDir = !string.IsNullOrEmpty(regMachineDir) ? regMachineDir : _machineDefaultDir;
                    string machineUninst = System.IO.Path.Combine(machineDir, "Uninstall FloraLeaf.exe");
                    if (File.Exists(machineUninst) && (File.Exists(publicDesktopLnk) || !string.IsNullOrEmpty(regMachineDir)))
                    {
                        try
                        {
                            string tempUninst = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "FloraLeafSetupUI", "cleanup-machine-uninst.exe");
                            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(tempUninst));
                            File.Copy(machineUninst, tempUninst, true);
                            ProcessStartInfo uPsi = new ProcessStartInfo
                            {
                                FileName = tempUninst,
                                Arguments = "/S /allusers /KEEP_APP_DATA _?=" + machineDir,
                                WorkingDirectory = System.IO.Path.GetTempPath(),
                                UseShellExecute = true,
                                Verb = "runas"
                            };
                            using (Process up = Process.Start(uPsi))
                            {
                                if (up != null) up.WaitForExit(15000);
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        private void EnsureShortcutsAfterInstall(string targetDir, bool installAllUsers)
        {
            try
            {
                string exePath = System.IO.Path.Combine(targetDir, "FloraLeaf.exe");
                string userDesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string publicDesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
                string userProgramsDir = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
                string publicProgramsDir = Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms);

                string userDesktopLnk = System.IO.Path.Combine(userDesktopDir, "FloraLeaf.lnk");
                string publicDesktopLnk = System.IO.Path.Combine(publicDesktopDir, "FloraLeaf.lnk");
                string userStartMenuLnk = System.IO.Path.Combine(userProgramsDir, "FloraLeaf.lnk");
                string publicStartMenuLnk = System.IO.Path.Combine(publicProgramsDir, "FloraLeaf.lnk");

                if (installAllUsers)
                {
                    DeleteRegistryInstallKeys(RegistryHive.CurrentUser);
                }

                // Remove any numbered or copy duplicate shortcuts in user Desktop & Start Menu
                RemoveDuplicateFloraLeafShortcuts(userDesktopDir, userDesktopLnk);
                RemoveDuplicateFloraLeafShortcuts(publicDesktopDir, publicDesktopLnk);
                RemoveDuplicateFloraLeafShortcuts(userProgramsDir, userStartMenuLnk);
                RemoveDuplicateFloraLeafShortcuts(publicProgramsDir, publicStartMenuLnk);

                // Always try to remove Public Desktop shortcut so only userDesktopLnk exists (preventing 2 icons on Desktop)
                DeleteShortcutWithRetry(publicDesktopLnk);

                if (_optDesktopShortcut)
                {
                    // If Public Desktop shortcut still exists (e.g. locked/admin-owned) and already targets exePath,
                    // remove userDesktopLnk so there is never more than one FloraLeaf icon on the Desktop.
                    if (File.Exists(publicDesktopLnk))
                    {
                        DeleteShortcutWithRetry(userDesktopLnk);
                    }
                    else
                    {
                        CreateShortcutWithRetry(userDesktopLnk, exePath, targetDir);
                    }
                }
                else
                {
                    DeleteShortcutWithRetry(userDesktopLnk);
                    DeleteShortcutWithRetry(publicDesktopLnk);
                }

                if (_optStartMenuShortcut)
                {
                    if (installAllUsers)
                    {
                        if (File.Exists(publicStartMenuLnk))
                        {
                            DeleteShortcutWithRetry(userStartMenuLnk);
                        }
                        else
                        {
                            CreateShortcutWithRetry(userStartMenuLnk, exePath, targetDir);
                        }
                    }
                    else
                    {
                        DeleteShortcutWithRetry(publicStartMenuLnk);
                        if (File.Exists(publicStartMenuLnk))
                        {
                            DeleteShortcutWithRetry(userStartMenuLnk);
                        }
                        else
                        {
                            CreateShortcutWithRetry(userStartMenuLnk, exePath, targetDir);
                        }
                    }
                }
                else
                {
                    DeleteShortcutWithRetry(userStartMenuLnk);
                    DeleteShortcutWithRetry(publicStartMenuLnk);
                }

                RefreshShellViews(userDesktopDir, publicDesktopDir);
            }
            catch { }
        }

        private static void CleanupAllShortcuts()
        {
            try
            {
                string userDesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string publicDesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
                string userProgramsDir = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
                string publicProgramsDir = Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms);

                RemoveDuplicateFloraLeafShortcuts(userDesktopDir, null);
                RemoveDuplicateFloraLeafShortcuts(publicDesktopDir, null);
                RemoveDuplicateFloraLeafShortcuts(userProgramsDir, null);
                RemoveDuplicateFloraLeafShortcuts(publicProgramsDir, null);

                RefreshShellViews(userDesktopDir, publicDesktopDir);
            }
            catch { }
        }

        private static void RemoveDuplicateFloraLeafShortcuts(string folder, string keepExactPath)
        {
            if (string.IsNullOrEmpty(folder) || !Directory.Exists(folder)) return;
            try
            {
                foreach (string file in Directory.GetFiles(folder, "FloraLeaf*.lnk", SearchOption.TopDirectoryOnly))
                {
                    if (!string.IsNullOrEmpty(keepExactPath) &&
                        string.Equals(file, keepExactPath, StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }
                    DeleteShortcutWithRetry(file);
                }
            }
            catch { }
        }

        private static void DeleteShortcutWithRetry(string lnkPath)
        {
            if (string.IsNullOrEmpty(lnkPath)) return;
            for (int i = 0; i < 4; i++)
            {
                try
                {
                    if (!File.Exists(lnkPath))
                        return;
                    File.SetAttributes(lnkPath, FileAttributes.Normal);
                    File.Delete(lnkPath);
                    SHChangeNotify(SHCNE_DELETE, SHCNF_PATHW | SHCNF_FLUSH, lnkPath, null);
                    return;
                }
                catch
                {
                    Thread.Sleep(100);
                }
            }
        }

        private static void CreateShortcutWithRetry(string lnkPath, string targetExe, string workingDir)
        {
            if (string.IsNullOrEmpty(lnkPath) || string.IsNullOrEmpty(targetExe)) return;
            for (int attempt = 0; attempt < 5; attempt++)
            {
                try
                {
                    string dir = System.IO.Path.GetDirectoryName(lnkPath);
                    if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                        Directory.CreateDirectory(dir);

                    // Always recreate: drop any existing shortcut so a stale target or icon never survives
                    if (File.Exists(lnkPath)) { File.SetAttributes(lnkPath, FileAttributes.Normal); File.Delete(lnkPath); }

                    Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                    if (shellType == null) return;
                    object shell = Activator.CreateInstance(shellType);
                    object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                    if (shortcut != null)
                    {
                        Type scType = shortcut.GetType();
                        scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe });
                        scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDir });
                        scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe + ",0" });
                        scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "FloraLeaf" });
                        scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
                    }

                    if (File.Exists(lnkPath))
                    {
                        SHChangeNotify(SHCNE_CREATE, SHCNF_PATHW | SHCNF_FLUSH, lnkPath, null);
                        SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW | SHCNF_FLUSH, lnkPath, null);
                        return;
                    }
                }
                catch { }
                Thread.Sleep(150);
            }
        }

        private static void RefreshShellViews(string userDesktopDir, string publicDesktopDir)
        {
            try
            {
                if (!string.IsNullOrEmpty(userDesktopDir) && Directory.Exists(userDesktopDir))
                    SHChangeNotify(SHCNE_UPDATEDIR, SHCNF_PATHW | SHCNF_FLUSH, userDesktopDir, null);
                if (!string.IsNullOrEmpty(publicDesktopDir) && Directory.Exists(publicDesktopDir))
                    SHChangeNotify(SHCNE_UPDATEDIR, SHCNF_PATHW | SHCNF_FLUSH, publicDesktopDir, null);
                SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST | SHCNF_FLUSH, IntPtr.Zero, IntPtr.Zero);
            }
            catch { }
        }

        private static long GetDirectorySizeFast(string dirPath)
        {
            if (!Directory.Exists(dirPath)) return 0;
            long total = 0;
            try
            {
                foreach (string f in Directory.EnumerateFiles(dirPath, "*", SearchOption.AllDirectories))
                {
                    try { total += new FileInfo(f).Length; } catch { }
                }
            }
            catch { }
            return total;
        }

        private void ShowError(string msg)
        {
            _errorBanner.Text = msg;
            _errorBanner.Visibility = Visibility.Visible;
        }

        private void LaunchInstalledApp()
        {
            try
            {
                string exe = System.IO.Path.Combine(_pathBox.Text.Trim(), "FloraLeaf.exe");
                if (File.Exists(exe))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = exe,
                        Arguments = "--from-setup",
                        WorkingDirectory = System.IO.Path.GetDirectoryName(exe),
                        UseShellExecute = true
                    });
                }
            }
            catch { }
        }

        // =====================================================================
        // EMBEDDED RESOURCE HELPERS & SCREENSHOT VERIFICATION SUITE
        // =====================================================================
        private static BitmapSource LoadEmbeddedImage(string resourceName)
        {
            try
            {
                Assembly asm = Assembly.GetExecutingAssembly();
                using (Stream s = asm.GetManifestResourceStream(resourceName))
                {
                    if (s != null)
                    {
                        BitmapImage bmp = new BitmapImage();
                        bmp.BeginInit();
                        bmp.StreamSource = s;
                        bmp.CacheOption = BitmapCacheOption.OnLoad;
                        bmp.EndInit();
                        bmp.Freeze();
                        return bmp;
                    }
                }
            }
            catch { }
            return null;
        }

        private static string LoadEmbeddedText(string resourceName)
        {
            try
            {
                Assembly asm = Assembly.GetExecutingAssembly();
                using (Stream s = asm.GetManifestResourceStream(resourceName))
                {
                    if (s != null)
                    {
                        using (StreamReader sr = new StreamReader(s))
                            return sr.ReadToEnd();
                    }
                }
            }
            catch { }
            return "FloraLeaf MIT License";
        }

        private async Task RunScreenshotSuite()
        {
            Directory.CreateDirectory(_screenshotDir);
            await Task.Delay(250);
            SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "1-main-ready.png"));

            // Hover close button
            if (_closeBtn != null)
            {
                _closeBtn.Background = new SolidColorBrush(Color.FromArgb(220, 225, 70, 70));
                ((Shape)_closeBtn.Child).Stroke = Brushes.White;
                await Task.Delay(80);
                SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "hover-close.png"));
                _closeBtn.Background = BrushOf(ColHitTransparent);
                ((Shape)_closeBtn.Child).Stroke = BrushOf(ColMuted);
            }

            // Hover min button
            if (_minBtn != null)
            {
                _minBtn.Background = BrushOf(ColPanel3);
                ((Shape)_minBtn.Child).Fill = Brushes.White;
                await Task.Delay(80);
                SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "hover-min.png"));
                _minBtn.Background = BrushOf(ColHitTransparent);
                ((Shape)_minBtn.Child).Fill = BrushOf(ColMuted);
            }

            // Expand Customize Drawer + Slide 2
            ShowSlide(1);
            ToggleCustomizeDrawer(true);
            await Task.Delay(200);
            SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "2-customize-expanded.png"));

            // Collapse Customize Drawer + Show License Modal
            ToggleCustomizeDrawer(false);
            _licenseModal.Visibility = Visibility.Visible;
            await Task.Delay(200);
            SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "3-license-modal.png"));
            _licenseModal.Visibility = Visibility.Collapsed;

            // Show Installing State (64%)
            ShowSlide(2);
            _readyPanel.Visibility = Visibility.Collapsed;
            _installingPanel.Visibility = Visibility.Visible;
            _installingPathLabel.Text = "Installing to: " + _userDefaultDir;
            UpdateProgressBarUI(64, "Decompressing FloraLeaf package...");
            await Task.Delay(200);
            SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "4-installing-progress.png"));

            // Show Finished State
            ShowSlide(0);
            _installingPanel.Visibility = Visibility.Collapsed;
            _finishedPanel.Visibility = Visibility.Visible;
            _finishedPathLabel.Text = "Installed to " + _userDefaultDir;
            await Task.Delay(200);
            SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "5-finished.png"));

            // Switch to Uninstaller Ready State
            _isUninstallMode = true;
            _headerSubtitle.Text = "  •  Uninstall FloraLeaf";
            _dotsPanel.Visibility = Visibility.Hidden;
            ShowUninstallHero();
            _finishedPanel.Visibility = Visibility.Collapsed;
            _uninstallReadyPanel.Visibility = Visibility.Visible;
            await Task.Delay(200);
            SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "6-uninstaller-ready.png"));

            // Switch to Uninstaller Finished State
            _uninstallReadyPanel.Visibility = Visibility.Collapsed;
            _finishedTitleLabel.Text = "FloraLeaf Has Been Uninstalled";
            _finishedPathLabel.Text = "All application files and shortcuts have been removed from your computer.";
            _startNowBtnText.Text = "✓   Done";
            _startNowBtn.Width = 210;
            _startNowBtn.Visibility = Visibility.Visible;
            _closeLinkLabel.Visibility = Visibility.Collapsed;
            _finishedPanel.Visibility = Visibility.Visible;
            await Task.Delay(200);
            SaveWindowPng(System.IO.Path.Combine(_screenshotDir, "7-uninstaller-finished.png"));
        }

        private void SaveWindowPng(string filePath)
        {
            UpdateLayout();
            int w = (int)Math.Ceiling(ActualWidth);
            int h = (int)Math.Ceiling(ActualHeight);
            RenderTargetBitmap rtb = new RenderTargetBitmap(w, h, 96, 96, PixelFormats.Pbgra32);
            rtb.Render(this);
            PngBitmapEncoder enc = new PngBitmapEncoder();
            enc.Frames.Add(BitmapFrame.Create(rtb));
            using (FileStream fs = new FileStream(filePath, FileMode.Create, FileAccess.Write))
            {
                enc.Save(fs);
            }
        }
    }
}

