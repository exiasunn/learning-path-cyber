# Learning Path Cyber

Carte interactive de compétences en cybersécurité, conçue pour structurer mon propre apprentissage de la cybersécurité, puis partagée avec d'autres étudiants.

**Site :** <https://exiasunn.github.io/learning-path-cyber/>

![Carte des secteurs](screenshot.png)

## Contenu

Les concepts sont rangés en 7 secteurs : fondations, offensive, défensive, systèmes et architecture, GRC, monde professionnel, veille et IA.

Chacun a des objectifs, des ressources pour comprendre et pratiquer, les outils utilisés, quelques questions d'entretien et ses prérequis.

## Fonctionnalités

On peut suivre sa progression concept par concept, s'entraîner sur les questions et exporter ses données en JSON. Tout reste dans le navigateur (localStorage) : pas de compte, pas de serveur.

## Structure

```text
index.html   structure de la page
style.css    styles
app.js       logique de l'application
data.js      contenu : secteurs et concepts
tools/       vérification des liens (check_links.py)
```

Pas de framework ni de dépendance, seulement du HTML, du CSS et du JavaScript.

## Sécurité

- Content-Security-Policy : les scripts ne peuvent venir que du site lui-même.
- Les textes sont échappés avant affichage, et un fichier importé est validé champ par champ.

## Licence

Code sous licence [MIT](LICENSE). Contenu de `data.js` sous licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

---

Réalisé avec l'aide d'une IA (Claude).
