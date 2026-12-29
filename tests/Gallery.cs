using System;
using System.Drawing;
using System.Windows.Forms;

// Disposable offline window for trying a real multi-step task without touching personal data.
class Gallery
{
    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        var window = new Form { Text = "BYOCursor · 虚构展馆", ClientSize = new Size(560, 300),
            StartPosition = FormStartPosition.CenterScreen, BackColor = Color.White,
            Font = new Font("Microsoft YaHei UI", 13) };
        var heading = new Label { Left = 35, Top = 36, Width = 485, Height = 86, Text = "周末展馆  /  请选择展览" };
        var left = new Button { Left = 35, Top = 140, Width = 220, Height = 64, Text = "深海展" };
        var right = new Button { Left = 295, Top = 140, Width = 220, Height = 64, Text = "星空展" };
        window.Controls.AddRange(new Control[] {heading, left, right});
        string exhibit = null;
        EventHandler choose = (sender, e) => {
            if (exhibit == null)
            {
                exhibit = ((Button)sender).Text;
                heading.Text = exhibit + "  /  参观指南";
                left.Text = "开放时间";
                right.Text = "展厅位置";
            }
            else
            {
                heading.Text = exhibit + "  /  " + ((Button)sender).Text + "\n" +
                    (sender == left ? (exhibit == "星空展" ? "10:30 - 19:00" : "09:00 - 17:00") :
                    (exhibit == "星空展" ? "三楼" : "一楼"));
                left.Visible = right.Visible = false;
            }
            if (args.Length > 0) Console.WriteLine(exhibit == "星空展" ? (sender == left ? "hours" : "stars") : "ocean");
        };
        left.Click += choose;
        right.Click += choose;
        if (args.Length > 0) window.Shown += delegate { Console.WriteLine(window.Handle.ToInt64()); };
        Application.Run(window);
    }
}
