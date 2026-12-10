import { render } from "solid-js/web";
import App from "./App";
import "./styles/sidebar.css";
import { t } from "@/shared/i18n";

document.title = t("pageSidebarTitle");

const root = document.getElementById("root");
if (root) {
	render(() => <App />, root);
}
