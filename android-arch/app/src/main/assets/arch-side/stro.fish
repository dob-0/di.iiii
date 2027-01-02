# di.stro's command line on a phone: our rings when a line opens. It comes with each version of the app.
# Your own settings go in ~/.config/fish/ and win over these; the prompt is ~/.config/starship.toml.
function fish_greeting
    status is-login; and fastfetch
end
